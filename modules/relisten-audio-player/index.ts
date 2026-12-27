import type { EventEmitter, EventSubscription } from 'expo-modules-core';

// Import the native module. On web, it will be resolved to RelistenAudioPlayer.web.ts
// and on native platforms to RelistenAudioPlayer.ts
import RelistenAudioPlayerModule from './src/RelistenAudioPlayerModule';
import { log } from '@/relisten/util/logging';

const logger = log.extend('relisten-audio-player');

function normalizeNativeTimeMs(value: number | undefined): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return undefined;
  }

  const milliseconds = Math.floor(value);
  return Number.isSafeInteger(milliseconds) ? Math.max(0, milliseconds) : undefined;
}

const emitter: EventEmitter<{
  onError: (event: RelistenErrorEvent) => void;
  onPlaybackStateChanged: (event: RelistenPlaybackStateChangedEvent) => void;
  onPlaybackSnapshot: (event: RelistenPlaybackSnapshot) => void;
  onPlaybackProgressChanged: (event: RelistenPlaybackProgressChangedEvent) => void;
  onDownloadProgressChanged: (event: RelistenDownloadProgressChangedEvent) => void;
  onTrackChanged: (event: RelistenTrackChangedEvent) => void;
  onRemoteControl: (event: RelistenRemoteControlEvent) => void;
  onTrackStreamingCacheComplete: (event: RelistenTrackStreamingCacheCompleteEvent) => void;
  onAudioOutputRouteChanged: (event: AudioOutputRoute) => void;
}> = RelistenAudioPlayerModule;

export interface RelistenStreamable {
  url: string;
  identifier: string;
  cacheKey: string;
  title: string;
  artist: string;
  albumTitle: string;
  albumArt: string;
  downloadDestination?: string;
  /**
   * The part of the file to play, in ms into the file. Either may be absent
   * (the file's start or end). Positions, durations and seeks are then
   * relative to the clip: 0 is startMs, and the track ends at endMs.
   */
  startMs?: number;
  endMs?: number;
  /** Overlap into this successor, in milliseconds (local iOS playback). */
  crossfadeMs?: number;
}

export enum RelistenPlaybackState {
  Stopped = 'Stopped',
  Playing = 'Playing',
  Paused = 'Paused',
  Stalled = 'Stalled',
}

export enum RelistenPlaybackErrorKind {
  InvalidSource = 'invalidSource',
  NetworkUnavailable = 'networkUnavailable',
  NetworkTimeout = 'networkTimeout',
  SslFailure = 'sslFailure',
  HttpStatus = 'httpStatus',
  SourceNotFound = 'sourceNotFound',
  InvalidMedia = 'invalidMedia',
  InsufficientData = 'insufficientData',
  UnsupportedFormat = 'unsupportedFormat',
  IncompatibleTracks = 'incompatibleTracks',
  SourceIdentityMismatch = 'sourceIdentityMismatch',
  InvalidState = 'invalidState',
  AudioPipeline = 'audioPipeline',
  Unknown = 'unknown',
}

export type RelistenPlaybackErrorPlatform = 'ios' | 'android';

export interface RelistenPlaybackError {
  kind: RelistenPlaybackErrorKind;
  message: string;
  description?: string;
  isRetryable: boolean;
  platform: RelistenPlaybackErrorPlatform;
  platformCode?: number;
  platformName?: string;
  httpStatus?: number;
}

export interface RelistenErrorEvent {
  error: RelistenPlaybackError;
  identifier: string | undefined;
}

export interface RelistenPlaybackStateChangedEvent {
  newPlaybackState: RelistenPlaybackState;
}

export interface RelistenPlaybackProgressChangedEvent {
  elapsed: number | undefined;
  duration: number | undefined;
}

/**
 * One live native observation, captured before asynchronous delivery. Requires a matching binary.
 * sessionId identifies a backend instance; sequence increases within that instance, not across launches.
 * Identity names one queue occurrence and its source. Absent identity means no active native track;
 * the listener keeps its last queue selection while applying the reported transport state.
 * elapsed/duration are seconds. Missing timing retains the same entry's confirmed timing, or uses
 * zero/catalog duration for a newly selected entry. checkpoint requests an immediate Realm save.
 */
export interface RelistenPlaybackSnapshot {
  sessionId: string;
  sequence: number;
  identifier?: string;
  sourceTrackUuid?: string;
  elapsed?: number;
  duration?: number;
  playbackState: RelistenPlaybackState;
  checkpoint: boolean;
}

export interface RelistenDownloadProgressChangedEvent {
  forActiveTrack: boolean;
  downloadedBytes: number;
  totalBytes: number;
}

export interface RelistenTrackChangedEvent {
  previousIdentifier?: string;
  currentIdentifier?: string;
}

/**
 * A command from the lock screen, Control Center, a headset, CarPlay or the
 * Android notification. Outside remote mode, `method` is `play`, `resume`,
 * `pause`, `nextTrack` or `prevTrack`. In remote mode (`setRemoteOutput`) the
 * native player acts on none of them itself: every command arrives here as
 * `play`, `pause`, `nextTrack`, `prevTrack` or `seek` (with
 * `positionSeconds`), carrying the `generation` of the state the system
 * showed when the listener pressed it.
 */
export interface RelistenRemoteControlEvent {
  method?: string;
  /** Remote mode only: the generation of the remote output state the command was meant for. */
  generation?: number;
  /** For `seek`: the position the listener chose, in seconds. */
  positionSeconds?: number;
}

/**
 * What a remote output, a Sonos room, is playing, shown on the lock screen,
 * in Control Center and in the Android notification as the app's own.
 *
 * The first state starts remote mode and `null` ends it. While remote mode
 * lasts, system controls go to JavaScript only (`RelistenRemoteControlEvent`)
 * and never start the phone's own stream. On iOS, while `playing` is true,
 * the phone also plays silence so the app keeps running and can follow the
 * room; it continues for a minute after the room pauses. On an AirPlay or
 * CarPlay route iOS plays no silence and shows no tile, since silence would
 * take the TV or the car, though commands still arrive. On Android, the
 * playback service holds a wake lock while `playing` is true and while a
 * command waits for the state that answers it. A `playing` state more than
 * 45 seconds old shows as paused there and releases the lock.
 *
 * Send the state again after every command, even when nothing changed: a
 * command's effect on the system's play button is shown at once and undone
 * if no state confirms it within a few seconds.
 */
export interface RelistenRemoteOutputState {
  /** Changes whenever a different room is shown; commands carry it back. */
  generation: number;
  playing: boolean;
  title: string;
  artist: string;
  /** The line iOS shows under the artist. It names the room, the only place iOS lets the app say where the music plays. */
  albumTitle: string;
  albumArt?: string;
  durationSeconds?: number;
  elapsedSeconds?: number;
  /** When `elapsedSeconds` was observed, as `Date.now()`. Native code advances the playhead from it while `playing`. */
  observedAtMs: number;
}

export interface RelistenTrackStreamingCacheCompleteEvent {
  identifier: string;
  totalBytes: number;
}

export interface PlaybackProgress {
  playbackProgress: RelistenPlaybackProgressChangedEvent;
  activeTrackDownloadProgress: RelistenDownloadProgressChangedEvent;
}

/** The system's media output. The phone's own speaker or earpiece has an empty name. */
export interface AudioOutputRoute {
  name: string;
  isExternal: boolean;
  /** Missing from binaries built before it was added. */
  kind?: AudioOutputKind;
}

export type AudioOutputKind = 'builtIn' | 'airplay' | 'bluetooth' | 'wired' | 'car' | 'other';

class RelistenGaplessPlayer {
  /** Preview a range in the editor without replacing the queue. Both times are
   * milliseconds from the start of the file. Resolves true at the cut or false on cancellation.
   */
  previewClip(url: string, startMs: number, endMs: number): Promise<boolean> {
    return RelistenAudioPlayerModule.previewClip(url, startMs, endMs);
  }

  /** File position in milliseconds, including while paused. Null before playback is ready. */
  clipPreviewPosition(): Promise<number | null> {
    return RelistenAudioPlayerModule.clipPreviewPosition();
  }

  setClipPreviewPaused(paused: boolean): Promise<void> {
    return RelistenAudioPlayerModule.setClipPreviewPaused(paused);
  }

  stopClipPreview(): Promise<void> {
    return RelistenAudioPlayerModule.stopClipPreview();
  }

  /** Read the route without starting playback or activating the audio session. */
  getAudioOutputRoute(): AudioOutputRoute {
    return RelistenAudioPlayerModule.getAudioOutputRoute();
  }

  /** Observe route snapshots, including changes while playback is paused. */
  addAudioOutputRouteListener(listener: (route: AudioOutputRoute) => void): EventSubscription {
    return emitter.addListener('onAudioOutputRouteChanged', listener);
  }

  addErrorListener(listener: (event: RelistenErrorEvent) => void): EventSubscription {
    return emitter.addListener('onError', listener);
  }

  addPlaybackStateListener(
    listener: (event: RelistenPlaybackStateChangedEvent) => void
  ): EventSubscription {
    return emitter.addListener('onPlaybackStateChanged', listener);
  }

  addPlaybackProgressListener(
    listener: (event: RelistenPlaybackProgressChangedEvent) => void
  ): EventSubscription {
    return emitter.addListener('onPlaybackProgressChanged', listener);
  }

  addPlaybackSnapshotListener(
    listener: (event: RelistenPlaybackSnapshot) => void
  ): EventSubscription {
    return emitter.addListener('onPlaybackSnapshot', listener);
  }

  addDownloadProgressListener(
    listener: (event: RelistenDownloadProgressChangedEvent) => void
  ): EventSubscription {
    return emitter.addListener('onDownloadProgressChanged', listener);
  }

  addTrackChangedListener(listener: (event: RelistenTrackChangedEvent) => void): EventSubscription {
    return emitter.addListener('onTrackChanged', listener);
  }

  /**
   * Commands from system controls. A command carrying a generation was
   * pressed on a remote output's lock screen; it is dropped unless that
   * output is still the one shown (`setRemoteOutput`), so a late press never
   * reaches a room or an output that replaced it.
   */
  addRemoteControlListener(
    listener: (event: RelistenRemoteControlEvent) => void
  ): EventSubscription {
    return emitter.addListener('onRemoteControl', (event) => {
      if (event.generation !== undefined && event.generation !== this.remoteOutputGeneration) {
        logger.debug(`dropping remote command for generation ${event.generation}`);
        return;
      }
      listener(event);
    });
  }

  addTrackStreamingCacheCompleteListener(
    listener: (event: RelistenTrackStreamingCacheCompleteEvent) => void
  ): EventSubscription {
    return emitter.addListener('onTrackStreamingCacheComplete', listener);
  }

  get currentState(): `${RelistenPlaybackState}` {
    logger.debug('get currentState called');
    return RelistenAudioPlayerModule.currentStateStr();
  }

  get currentDuration(): number | undefined {
    logger.debug('get currentDuration called');
    return RelistenAudioPlayerModule.currentDuration();
  }

  get elapsed(): number | undefined {
    logger.debug('get elapsed called');
    return RelistenAudioPlayerModule.elapsed();
  }

  get volume(): number {
    logger.debug('get volume called');
    return RelistenAudioPlayerModule.volume();
  }

  set volume(newVolume: number) {
    logger.debug('set volume called');
    RelistenAudioPlayerModule.setVolume(newVolume);
  }

  playbackProgress(): Promise<PlaybackProgress> {
    logger.debug('playbackProgress called');
    return RelistenAudioPlayerModule.playbackProgress();
  }

  play(streamable: RelistenStreamable, startingAtMs?: number): Promise<void> {
    const nativeStartingAtMs = normalizeNativeTimeMs(startingAtMs);

    if (startingAtMs !== undefined && nativeStartingAtMs === undefined) {
      logger.warn('Ignoring invalid native playback start time', { startingAtMs });
    }

    logger.debug(`play called startingAtMs=${nativeStartingAtMs}`, streamable);
    return RelistenAudioPlayerModule.play(streamable, nativeStartingAtMs);
  }

  setNextStream(streamable?: RelistenStreamable) {
    logger.debug('setNextStream called', streamable);
    RelistenAudioPlayerModule.setNextStream(streamable);
  }

  setRepeatMode(repeatMode: number) {
    logger.debug('setRepeatMode called', repeatMode);
    RelistenAudioPlayerModule.setRepeatMode(repeatMode);
  }

  setShuffleMode(shuffleMode: number) {
    logger.debug('setShuffleMode called', shuffleMode);
    RelistenAudioPlayerModule.setShuffleMode(shuffleMode);
  }

  resume(): Promise<void> {
    logger.debug('resume called');
    return RelistenAudioPlayerModule.resume();
  }

  pause(): Promise<void> {
    logger.debug('pause called');
    return RelistenAudioPlayerModule.pause();
  }

  private stopPromise: Promise<void> | undefined = undefined;
  stop(): Promise<void> {
    if (this.stopPromise) {
      logger.debug('stop already in flight; returning the same promise');
      return this.stopPromise;
    }

    logger.debug('stop called');
    const stopPromise = RelistenAudioPlayerModule.stop();

    stopPromise.then(() => {
      this.stopPromise = undefined;
    });

    this.stopPromise = stopPromise;

    return stopPromise;
  }

  next(): Promise<void> {
    logger.debug('next called');
    return RelistenAudioPlayerModule.next();
  }

  prepareAudioSession() {
    logger.debug('prepareAudioSession called');
    RelistenAudioPlayerModule.prepareAudioSession();
  }

  seekTo(pct: number): Promise<void> {
    logger.debug('seekTo called');
    return RelistenAudioPlayerModule.seekTo(pct);
  }

  /** Whether this binary has remote mode. JavaScript delivered over the air can run on older binaries. */
  get supportsRemoteOutput(): boolean {
    return typeof RelistenAudioPlayerModule.setRemoteOutput === 'function';
  }

  /** The generation of the remote output shown now, if any; see `addRemoteControlListener`. */
  private remoteOutputGeneration: number | undefined;

  /** Shows a remote output's state as the app's own, or ends remote mode with `null`. See `RelistenRemoteOutputState`. */
  setRemoteOutput(state: RelistenRemoteOutputState | null) {
    if (!this.supportsRemoteOutput) {
      return;
    }
    this.remoteOutputGeneration = state?.generation;
    RelistenAudioPlayerModule.setRemoteOutput(state);
  }

  seekToTime(timeMs: number): Promise<void> {
    const nativeTimeMs = normalizeNativeTimeMs(timeMs);

    if (nativeTimeMs === undefined) {
      logger.warn('Ignoring invalid native seek time', { timeMs });
      return Promise.resolve();
    }

    logger.debug('seekToTime called', { timeMs: nativeTimeMs });
    return RelistenAudioPlayerModule.seekToTime(nativeTimeMs);
  }
}

export const nativePlayer = new RelistenGaplessPlayer();
