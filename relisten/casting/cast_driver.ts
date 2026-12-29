import { clipDuration, playedSeconds, toFileTime } from '@/relisten/playlists/playlist_ranges';
import {
  default as GoogleCast,
  MediaPlayerState,
  MediaStatus,
  MediaQueueData,
  MediaQueueItem,
  MediaQueueType,
  MediaRepeatMode,
  RemoteMediaClient,
} from 'react-native-google-cast';
import { RelistenStreamable, RelistenPlaybackState } from '@/modules/relisten-audio-player';
import {
  PlayerQueueTrack,
  PlayerRepeatState,
  PlayerShuffleState,
} from '@/relisten/player/relisten_player_queue';
import { PlaybackDriver, PlaybackQueueContext } from '@/relisten/player/playback_driver';
import { PlaybackSource } from '@/relisten/player/shared_state';
import { log } from '@/relisten/util/logging';

const logger = log.extend('cast-driver');

const DEFAULT_CONTENT_TYPE = 'audio/mpeg';

/** A trimmed entry's range, in ms into the file, as sent in an item's customData. */
export interface CastClip {
  startMs?: number;
  endMs?: number;
}

/** The clip a receiver item plays; a receiver reports and seeks in the file's time. */
export function castClipOf(customData: unknown): CastClip {
  const data = (customData ?? {}) as CastClip;
  return {
    startMs: typeof data.startMs === 'number' ? data.startMs : undefined,
    endMs: typeof data.endMs === 'number' ? data.endMs : undefined,
  };
}

export function mapRepeatState(repeatState: PlayerRepeatState) {
  switch (repeatState) {
    case PlayerRepeatState.REPEAT_TRACK:
      return MediaRepeatMode.SINGLE;
    case PlayerRepeatState.REPEAT_QUEUE:
      return MediaRepeatMode.ALL;
    default:
      return MediaRepeatMode.OFF;
  }
}

export function mapMediaPlayerState(playerState: MediaPlayerState | null | undefined) {
  switch (playerState) {
    case MediaPlayerState.PAUSED:
      return RelistenPlaybackState.Paused;
    case MediaPlayerState.PLAYING:
      return RelistenPlaybackState.Playing;
    case MediaPlayerState.BUFFERING:
      return RelistenPlaybackState.Stalled;
    case MediaPlayerState.IDLE:
    default:
      return RelistenPlaybackState.Stopped;
  }
}

function buildStreamable(track: PlayerQueueTrack) {
  // Force streaming URLs for Cast (offline file URLs are local-only).
  return track.toStreamable(false, { forceStreaming: true });
}

function buildQueueItems(tracks: PlayerQueueTrack[]): MediaQueueItem[] {
  return tracks.map((track) => {
    const streamable = buildStreamable(track);
    const clip = { startMs: streamable.startMs, endMs: streamable.endMs };

    return {
      autoplay: true,
      preloadTime: 20,
      // A trimmed entry: the receiver starts at the clip and moves on at its end.
      startTime: clip.startMs !== undefined ? toFileTime(clip, 0) : undefined,
      playbackDuration: clipDuration(clip),
      mediaInfo: {
        contentUrl: streamable.url,
        contentType: DEFAULT_CONTENT_TYPE,
        metadata: {
          type: 'musicTrack',
          title: streamable.title,
          artist: streamable.artist,
          albumTitle: streamable.albumTitle,
          images: streamable.albumArt ? [{ url: streamable.albumArt }] : [],
        },
        customData: {
          identifier: streamable.identifier,
          sourceTrackUuid: track.sourceTrack.uuid,
          ...clip,
        },
      },
    };
  });
}

/** Where a lone item starts, in the file: the clip's start plus the player's offset into it. */
function singleItemStartTime(streamable: RelistenStreamable, startTimeMs?: number) {
  const seconds = toFileTime(streamable, (startTimeMs ?? 0) / 1000);
  return seconds > 0 ? seconds : undefined;
}

export function buildQueueData(queueContext: PlaybackQueueContext): MediaQueueData {
  return {
    items: buildQueueItems(queueContext.orderedTracks),
    type: MediaQueueType.PLAYLIST,
    repeatMode: mapRepeatState(queueContext.repeatState),
    startIndex: queueContext.startIndex,
    // The queue's start time is in the file; the player's is from the clip's start.
    startTime: queueContext.startTimeMs
      ? queueContext.orderedTracks[queueContext.startIndex ?? 0]?.fileTime(
          queueContext.startTimeMs / 1000
        )
      : undefined,
  };
}

export class CastPlaybackDriver implements PlaybackDriver {
  name = 'cast';
  readonly source = PlaybackSource.Cast;
  readonly countsPlaysFromProgress = true;
  readonly pausesBeforeSwitching = true;
  readonly keepsPlayedOrder = false;

  constructor(private client: RemoteMediaClient) {}

  // The receiver can disconnect before a queued native read runs.
  requestStatus() {
    return this.client.requestStatus().catch((error) => {
      logger.debug('Failed to request Cast status', error);
    });
  }

  subscribe(
    onStatus: (status: MediaStatus | null) => void,
    onPosition: (seconds: number | null) => void
  ) {
    // A live update supersedes an outstanding initial read.
    let pendingStatus = true;
    let pendingPosition = true;
    const status = this.client.onMediaStatusUpdated((value) => {
      pendingStatus = false;
      onStatus(value);
    });
    const position = this.client.onMediaProgressUpdated((value) => {
      pendingPosition = false;
      onPosition(value);
    });
    this.client.getMediaStatus().then(
      (value) => {
        if (pendingStatus) onStatus(value);
      },
      (error) => logger.debug('Failed to read Cast status', error)
    );
    this.client.getStreamPosition().then(
      (value) => {
        if (pendingPosition) onPosition(value);
      },
      (error) => logger.debug('Failed to read Cast position', error)
    );
    return () => {
      pendingStatus = pendingPosition = false;
      status.remove();
      position.remove();
    };
  }

  private async handleCastError(action: string, error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    const shouldEndSession =
      message.includes('No media session is available') ||
      message.includes('Channel is not connected') ||
      message.includes('Cocoa error 32');

    if (shouldEndSession) {
      logger.warn(`Cast ${action} failed; ending session`, message);
      await GoogleCast.getSessionManager()
        .endCurrentSession(false)
        .catch(() => {});
      return;
    }

    logger.warn(`Cast ${action} failed`, error);
  }

  isActive() {
    return true;
  }

  /** Another output took the player: stop the receiver and end the Cast session. */
  released() {
    void GoogleCast.getSessionManager()
      .endCurrentSession(true)
      .catch((error) => logger.warn('Ending the Cast session failed', error));
  }

  async play(streamable: RelistenStreamable, queueContext?: PlaybackQueueContext): Promise<void> {
    try {
      if (queueContext && queueContext.orderedTracks.length > 0) {
        const normalizedQueueContext: PlaybackQueueContext = {
          ...queueContext,
          repeatState: PlayerRepeatState.REPEAT_OFF,
          shuffleState: PlayerShuffleState.SHUFFLE_OFF,
        };
        logger.debug('Loading queue on cast', {
          startIndex: normalizedQueueContext.startIndex,
          trackCount: normalizedQueueContext.orderedTracks.length,
          repeatState: normalizedQueueContext.repeatState,
          shuffleState: normalizedQueueContext.shuffleState,
        });

        await this.client.loadMedia({
          autoplay: normalizedQueueContext.autoplay,
          queueData: buildQueueData(normalizedQueueContext),
        });
        return;
      }

      await this.client.loadMedia({
        autoplay: queueContext?.autoplay ?? true,
        startTime: singleItemStartTime(streamable, queueContext?.startTimeMs),
        mediaInfo: {
          contentUrl: streamable.url,
          contentType: DEFAULT_CONTENT_TYPE,
          metadata: {
            type: 'musicTrack',
            title: streamable.title,
            artist: streamable.artist,
            albumTitle: streamable.albumTitle,
            images: streamable.albumArt ? [{ url: streamable.albumArt }] : [],
          },
          customData: {
            identifier: streamable.identifier,
            startMs: streamable.startMs,
            endMs: streamable.endMs,
          },
        },
      });
    } catch (error) {
      await this.handleCastError('play', error);
    }
  }

  async pause(): Promise<void> {
    try {
      await this.client.pause();
    } catch (error) {
      await this.handleCastError('pause', error);
    }
  }

  async resume(): Promise<void> {
    try {
      await this.client.play();
    } catch (error) {
      await this.handleCastError('resume', error);
    }
  }

  async stop(): Promise<void> {
    try {
      await this.client.stop();
    } catch (error) {
      await this.handleCastError('stop', error);
    }
  }

  async seekTo(pct: number): Promise<void> {
    try {
      const status = await this.client.getMediaStatus();
      const duration = status?.mediaInfo?.streamDuration;

      if (!duration || duration <= 0) {
        return;
      }

      const clip = castClipOf(status?.mediaInfo?.customData);
      await this.client.seek({
        position: toFileTime(clip, playedSeconds(clip, duration) * pct),
      });
    } catch (error) {
      await this.handleCastError('seek', error);
    }
  }

  async seekToTime(timeMs: number): Promise<void> {
    try {
      const status = await this.client.getMediaStatus();
      const clip = castClipOf(status?.mediaInfo?.customData);
      await this.client.seek({ position: toFileTime(clip, timeMs / 1000) });
    } catch (error) {
      await this.handleCastError('seek', error);
    }
  }

  setNextStream() {
    // Cast handles preloading internally via queue preloadTime.
  }
}
