import { DEFAULT_CROSSFADE_MS } from '@/relisten/playlists/sync/playlist_wire';
import { trackDuration } from '@/relisten/util/duration';
import { RelistenStreamable } from '@/modules/relisten-audio-player';
import { nativePlayer } from '@/modules/relisten-audio-player';
import { addPlayerListeners } from '@/relisten/player/native_playback_state_hooks';
import { RelistenPlayer } from '@/relisten/player/relisten_player';
import {
  currentTrackIdentifier,
  progress as sharedStateProgress,
} from '@/relisten/player/shared_state';
import { SourceTrack } from '@/relisten/realm/models/source_track';
import { EventSource } from '@/relisten/util/event_source';
import { realm } from '@/relisten/realm/schema';
import {
  PlayerCheckpointProps,
  PlayerState,
  PlayerStateProps,
} from '@/relisten/realm/models/player_state';
import { PlayerRepeatState, PlayerShuffleState } from '@/relisten/player/player_modes';
import { log } from '@/relisten/util/logging';
import { groupByUuid } from '@/relisten/util/group_by';
import { Realm } from '@realm/react';
import { v4 as uuid } from 'uuid';
import { indentString } from '@/relisten/util/string_indent';
import { endOfGroupIndex, groupRuns, shuffleKeepingGroups } from '@/relisten/player/queue_groups';

export { PlayerRepeatState, PlayerShuffleState } from '@/relisten/player/player_modes';

const logger = log.extend('player-queue');

const queueInstanceId = uuid();
let queueTrackId = 0;
// This caps the max tracks in queue at 100B
const MAX_QUEUE_TRACK_ID = 100_000_000_000;

function nextQueueTrackId() {
  queueTrackId++;

  if (queueTrackId >= MAX_QUEUE_TRACK_ID) {
    queueTrackId = 0;
  }

  return queueInstanceId + '_' + queueTrackId.toFixed(0);
}

/** Where a queue occurrence came from when it was enqueued from a playlist. */
export interface PlaylistQueueContext {
  playlistId: string;
  entryId: string;
  /** Shared by the occurrences of one playlist segment in one enqueue; shuffle keeps them together. */
  segmentInstanceId: string;
  /**
   * The part of the file the entry plays, in ms into the file, when it was
   * trimmed. Native plays only this part and reports positions from its start.
   */
  startMs?: number;
  endMs?: number;
  /** Defined for a playlist run, absent for individually queued tracks. */
  crossfadeMs?: number;
}

/** Decide at preload time so shuffle, repeat and queue edits use the audible order. */
export function transitionMs(from: PlayerQueueTrack | undefined, to: PlayerQueueTrack): number {
  if (!from || from.identifier === to.identifier) return 0;
  const a = from.playlistContext;
  const b = to.playlistContext;
  const sameTrack = from.sourceTrack.uuid === to.sourceTrack.uuid;
  if (sameTrack && a?.endMs != null && a.endMs === b?.startMs) return 0;
  const trimmed = a?.endMs != null || b?.startMs != null;
  if (
    !sameTrack &&
    !trimmed &&
    from.sourceTrack.sourceUuid === to.sourceTrack.sourceUuid &&
    from.sourceTrack.trackPosition + 1 === to.sourceTrack.trackPosition
  )
    return 0;
  if (a?.crossfadeMs != null && b?.crossfadeMs != null && a.playlistId === b.playlistId) {
    return b.crossfadeMs;
  }
  return trimmed ? DEFAULT_CROSSFADE_MS : 0;
}

export class PlayerQueueTrack {
  public identifier: string;
  public playlistContext?: PlaylistQueueContext;

  renewIdentifier() {
    this.identifier = nextQueueTrackId();
  }

  get durationLabel() {
    const length = this.playbackDuration;
    return length != null ? trackDuration(length) : this.sourceTrack.humanizedDuration;
  }

  /** Where playback starts in the file, in seconds: 0 unless the entry was trimmed. */
  get clipStartSeconds(): number {
    return (this.playlistContext?.startMs ?? 0) / 1000;
  }

  /**
   * How long this occurrence plays, in seconds: the trimmed part, or the whole
   * file. Undefined while the catalog has no duration and the end is open.
   */
  get playbackDuration(): number | undefined {
    const duration = this.sourceTrack.duration ?? undefined;
    const context = this.playlistContext;
    if (context?.startMs === undefined && context?.endMs === undefined) {
      return duration;
    }
    const end =
      context.endMs !== undefined ? Math.min(context.endMs / 1000, duration ?? Infinity) : duration;
    return end === undefined ? undefined : Math.max(0, end - this.clipStartSeconds);
  }

  /** A time in the file (a setlist or guide timestamp) as a position in this occurrence. */
  clipTime(fileSeconds: number): number {
    const position = Math.max(0, fileSeconds - this.clipStartSeconds);
    const duration = this.playbackDuration;
    return duration === undefined ? position : Math.min(position, duration);
  }

  constructor(
    public readonly sourceTrack: SourceTrack,
    public readonly title: string,
    public readonly artist: string,
    public readonly subtitle: string,
    public readonly albumTitle: string,
    public readonly albumArt: string
  ) {
    this.identifier = nextQueueTrackId();
  }

  /** Copy playback metadata into a fresh occurrence without changing this entry. */
  newOccurrence(): PlayerQueueTrack {
    const occurrence = new PlayerQueueTrack(
      this.sourceTrack,
      this.title,
      this.artist,
      this.subtitle,
      this.albumTitle,
      this.albumArt
    );
    // Play Next and Add to End keep a playlist group together through shuffle.
    occurrence.playlistContext = this.playlistContext;
    return occurrence;
  }

  /**
   * A queue entry for `sourceTrack`. `identifier` names an occurrence that
   * already exists elsewhere, such as in a Sonos room's queue; without it the
   * entry is a new occurrence.
   */
  static fromSourceTrack(sourceTrack: SourceTrack, identifier?: string) {
    const artist = sourceTrack.artist;
    const source = sourceTrack.source;
    const venue = sourceTrack.show.venue;

    // The show's artwork, the same URL the User Service gives a Sonos room,
    // so the phone, the lock screen, Cast and Sonos all show the same image.
    const albumArtUrl = `https://relisten.net/album-art/${sourceTrack.show.uuid}.png`;

    const track = new PlayerQueueTrack(
      sourceTrack,
      sourceTrack.title,
      [artist.name, source.displayDate, venue?.name].filter((part) => !!part).join(' • ') || '',
      [artist.name, source.displayDate, venue?.name, venue?.location]
        .filter((part) => !!part)
        .join(' • ') || '',
      [source.displayDate, venue?.name].filter((part) => !!part).join(' • ') || '',
      albumArtUrl
    );
    if (identifier !== undefined) {
      track.identifier = identifier;
    }
    return track;
  }

  toStreamable(
    allowStreamingCache: boolean,
    options?: {
      forceStreaming?: boolean;
    }
  ): RelistenStreamable {
    let url: string;
    let downloadDestination: string | undefined = undefined;

    if (!options?.forceStreaming && this.sourceTrack.offlineInfo?.isPlayableOffline()) {
      url = this.sourceTrack.downloadedFileLocation();
    } else {
      const streamingUrl = this.sourceTrack.streamingUrl();
      if (!streamingUrl) {
        throw new Error(`Source track ${this.sourceTrack.uuid} has no playable audio URL.`);
      }
      url = streamingUrl;

      if (
        !options?.forceStreaming &&
        allowStreamingCache &&
        this.sourceTrack.supportsOfflineDownload()
      ) {
        downloadDestination = this.sourceTrack.downloadedFileLocation();
      }
    }

    return {
      identifier: this.identifier,
      url,
      cacheKey: this.sourceTrack.uuid,
      title: this.title,
      artist: this.artist,
      albumTitle: this.albumTitle,
      albumArt: this.albumArt,
      downloadDestination,
      startMs: this.playlistContext?.startMs,
      endMs: this.playlistContext?.endMs,
    };
  }

  debugState() {
    return `identifier=${this.identifier}; title=${this.title}`.trim();
  }
}

export class RelistenPlayerQueue {
  constructor(public readonly player: RelistenPlayer) {
    this.onCurrentTrackChanged.addListener((track) => {
      this._displayedTrack = track;
    });
  }

  // region Private fields
  private _shuffleState = PlayerShuffleState.SHUFFLE_OFF;
  private _repeatState = PlayerRepeatState.REPEAT_OFF;

  private _nextTrack?: PlayerQueueTrack;
  private nextFadeMs = 0;
  private _nextTrackIndex?: number;

  private originalTracks: PlayerQueueTrack[] = [];
  private originalTracksCurrentIndex?: number;

  private shuffledTracks: PlayerQueueTrack[] = [];
  private shuffledTracksCurrentIndex?: number;

  private _displayedTrack?: PlayerQueueTrack;

  /**
   * Occurrences shuffle added on a player that keeps played tracks in place
   * (Sonos), so the songs before the current one play again in the shuffle.
   * Turning shuffle off removes those not yet played. Held in memory only: a
   * copy restored after a relaunch stays as an ordinary queue entry.
   */
  private replayCopyIds = new Set<string>();
  // endregion

  // region Public API
  onOrderedTracksChanged = new EventSource<PlayerQueueTrack[]>();
  onCurrentTrackChanged = new EventSource<PlayerQueueTrack | undefined>();
  onRepeatStateChanged = new EventSource<PlayerRepeatState>();
  onShuffleStateChanged = new EventSource<PlayerShuffleState>();

  public currentTrackPlaybackStartedAt: Date | undefined = undefined;
  public prevNextTrackIndexIntentOffset = 0;

  /** Inserts fresh occurrences after the current track and returns those queue entries. */
  queueNextTrack(queueTracks: PlayerQueueTrack[]): PlayerQueueTrack[] {
    const newEntries = queueTracks.map((track) => track.newOccurrence());
    function insertNext(arr: PlayerQueueTrack[], currentIndex: number | undefined) {
      const targetIndex = currentIndex !== undefined ? currentIndex + 1 : 0;
      const arrCopy = [...arr];

      arrCopy.splice(targetIndex, 0, ...newEntries);

      return arrCopy;
    }

    // Play Next lands after the rest of the current linked group, never inside it.
    // Both orders get the rule, so turning shuffle off or on can't split the link.
    this.originalTracks = insertNext(
      this.originalTracks,
      endOfGroupIndex(this.originalTracks, this.originalTracksCurrentIndex)
    );
    this.shuffledTracks = insertNext(
      this.shuffledTracks,
      endOfGroupIndex(this.shuffledTracks, this.shuffledTracksCurrentIndex)
    );

    this.recalculateNextTrack();
    this.onOrderedTracksChanged.dispatch(this.orderedTracks);
    this.savePlayerState(true);
    return newEntries;
  }

  /** Appends fresh occurrences and returns those queue entries for later actions such as Undo. */
  addTrackToEndOfQueue(queueTracks: PlayerQueueTrack[]): PlayerQueueTrack[] {
    const newEntries = queueTracks.map((track) => track.newOccurrence());
    this.originalTracks = [...this.originalTracks, ...newEntries];
    this.shuffledTracks = [...this.shuffledTracks, ...newEntries];

    this.recalculateNextTrack();
    this.onOrderedTracksChanged.dispatch(this.orderedTracks);
    this.savePlayerState(true);
    return newEntries;
  }

  reorderQueue(newQueue: PlayerQueueTrack[]) {
    const currentIdentifier = this.currentTrack?.identifier;
    this.originalTracks = [...newQueue];
    this.reshuffleTracks();

    if (currentIdentifier) this.recalculateTrackIndexes(currentIdentifier);

    this.recalculateNextTrack();
    this.onOrderedTracksChanged.dispatch(this.orderedTracks);
    this.savePlayerState(true);
  }

  moveQueueTrack(from: number, to: number) {
    function reorderItems<T>(data: T[], from: number, to: number): T[] {
      const newData = [...data];
      newData.splice(to, 0, newData.splice(from, 1)[0]);
      return newData;
    }

    const currentIdentifier = this.currentTrack?.identifier;
    // if in a shuffled state,
    if (this.shuffleState == PlayerShuffleState.SHUFFLE_ON) {
      this.shuffledTracks = reorderItems(this.shuffledTracks, from, to);
    } else {
      this.originalTracks = reorderItems(this.originalTracks, from, to);
    }

    if (currentIdentifier) this.recalculateTrackIndexes(currentIdentifier);
    this.recalculateNextTrack();
    this.onOrderedTracksChanged.dispatch(this.orderedTracks);
    this.savePlayerState(true);
  }

  replaceQueue(
    newQueue: PlayerQueueTrack[],
    playingTrackAtIndex: number | undefined,
    options?: { resetShuffle?: boolean }
  ) {
    this.player.cancelPendingPlayRequests('replaceQueue');
    // Replacing a queue invalidates native callbacks, including reused entry objects.
    for (const track of newQueue) track.renewIdentifier();
    this.originalTracks = [...newQueue];
    this.originalTracksCurrentIndex = undefined;
    this.replayCopyIds.clear();

    this.shuffledTracksCurrentIndex = undefined;
    this.prevNextTrackIndexIntentOffset = 0;
    this.reshuffleTracks();

    if (options?.resetShuffle && this._shuffleState !== PlayerShuffleState.SHUFFLE_OFF) {
      this._shuffleState = PlayerShuffleState.SHUFFLE_OFF;
      this.onShuffleStateChanged.dispatch(this._shuffleState);
      nativePlayer.setShuffleMode(this._shuffleState);
    }

    if (playingTrackAtIndex !== undefined) {
      this.player.playTrackAtIndex(playingTrackAtIndex);
    } else {
      // No selection yet: the caller starts playback next (a shuffled start, a
      // timestamp link), or the queue is being cleared. Selecting the first
      // track here would pin it in front when shuffle turns on.
      this.onCurrentTrackIdentifierChanged(undefined);
      if (newQueue.length === 0) {
        this.onCurrentTrackChanged.dispatch(undefined);
      }

      if (this.player.playbackIntentStarted) {
        this.player.stop();
      }
    }

    this.onOrderedTracksChanged.dispatch(this.orderedTracks);
    this.savePlayerState(true);
  }

  /**
   * Takes a remote player's order as this queue, as when a Sonos room's queue
   * was edited on another device. Unlike `replaceQueue`, each occurrence keeps
   * its identifier, so the phone and the room keep naming the same entries,
   * and `currentIdentifier` is selected without playing, since the room is
   * already playing it. The order is already the effective one, so shuffle
   * turns off.
   */
  adoptRemoteQueue(tracks: PlayerQueueTrack[], currentIdentifier: string | undefined) {
    this.player.cancelPendingPlayRequests('adoptRemoteQueue');
    const selected = remoteSelection(tracks, currentIdentifier, this.currentTrack?.identifier);
    this.originalTracks = [...tracks];
    this.shuffledTracks = [...tracks];
    this.clearCurrentTrack();
    this.prevNextTrackIndexIntentOffset = 0;

    // The remote order is the order; reshuffling it here would show a queue the room doesn't play.
    if (this._shuffleState !== PlayerShuffleState.SHUFFLE_OFF) {
      this._shuffleState = PlayerShuffleState.SHUFFLE_OFF;
      this.onShuffleStateChanged.dispatch(this._shuffleState);
      nativePlayer.setShuffleMode(this._shuffleState);
    }

    // Selects the occurrence, prepares nothing (the remote driver has no next stream), and saves.
    if (selected) {
      this.onCurrentTrackIdentifierChanged(selected);
    } else {
      this.ensureSelection();
    }
    this.onOrderedTracksChanged.dispatch(this.orderedTracks);
    this.savePlayerState(true);
  }

  removeTrackAtIndex(index: number) {
    const identifier = this.orderedTracks[index]?.identifier;
    return identifier ? this.removeTrackWithIdentifier(identifier) : false;
  }

  /**
   * Removes one occurrence. Removing the track the listener sees as playing
   * moves on the way a skip does: the track after it (or before it, at the
   * end) is selected, and keeps playing if playback was playing or starting.
   * A remote player moves on itself instead (`moveOnFromSelected`).
   */
  removeTrackWithIdentifier(identifier: string) {
    const removed = this.originalTracks.find((track) => track.identifier === identifier);
    if (!removed) {
      return false;
    }
    const currentIdentifier = this.currentTrack?.identifier;
    if (identifier === currentIdentifier && this.player.moveOnFromSelected(identifier)) {
      // A remote player moved on and keeps the occurrence as played (Sonos).
      return true;
    }

    // Removing the shown track moves past it. Removing the selection while a
    // tapped track is still starting keeps that track: stopping for the
    // removal cancels its play, so it is played again, from where it was
    // asked to start. Read all of this before the removal stops playback.
    const shownIdentifier = this.player.shownTrackIdentifier;
    const nextShown =
      identifier === shownIdentifier
        ? this.trackReplacing(identifier)
        : this.originalTracks.find((track) => track.identifier === shownIdentifier);
    const keepPlaying = this.player.isPlayingOrStarting;
    const startAt = nextShown ? this.player.pendingSeekToTime(nextShown.identifier) : undefined;

    this.applyPlaybackCheckpoint(() => {
      const stoppedPlayback = this.player.onQueueTrackRemoving(removed.identifier);
      this.originalTracks = this.originalTracks.filter(
        (entry) => entry.identifier !== removed.identifier
      );
      this.shuffledTracks = this.shuffledTracks.filter(
        (entry) => entry.identifier !== removed.identifier
      );

      if (!stoppedPlayback) {
        // Neither selected nor starting: the selection and playback are untouched.
        if (currentIdentifier) {
          this.recalculateTrackIndexes(currentIdentifier);
        }
        this.recalculateNextTrack();
        this.onOrderedTracksChanged.dispatch(this.orderedTracks);
        return;
      }

      if (nextShown) {
        this.recalculateTrackIndexes(nextShown.identifier);
      }
      this.onOrderedTracksChanged.dispatch(this.orderedTracks);
      this.onCurrentTrackChanged.dispatch(nextShown);
      if (nextShown && keepPlaying) {
        this.player.playTrackAtIndex(this.orderedTracks.indexOf(nextShown), startAt);
      }
    }, true);
    return true;
  }

  /** The track that takes a removed playing track's place: the next, or the previous at the end. */
  private trackReplacing(identifier: string): PlayerQueueTrack | undefined {
    const index = this.orderedTracks.findIndex((track) => track.identifier === identifier);
    return this.orderedTracks[index + 1] ?? this.orderedTracks[index - 1];
  }

  get shuffleState() {
    return this._shuffleState;
  }

  get repeatState() {
    return this._repeatState;
  }

  /**
   * The track the player shows: the last one `onCurrentTrackChanged`
   * announced. While a requested track loads it is that track, even though
   * `currentTrack` keeps the previous selection (or none, after
   * `replaceQueue`) until native playback confirms the switch. Screens that
   * mount mid-load read this so they match the screens already showing it.
   */
  get displayedTrack() {
    return this._displayedTrack;
  }

  get currentTrack() {
    const idx = this.currentIndex;

    if (idx === undefined) {
      return undefined;
    }

    return this.orderedTracks[idx];
  }

  get nextTrack() {
    return this._nextTrack;
  }

  get nextTrackIndex() {
    return this._nextTrackIndex;
  }

  get orderedTracks() {
    return this.shuffleState == PlayerShuffleState.SHUFFLE_ON
      ? this.shuffledTracks
      : this.originalTracks;
  }

  get currentIndex() {
    return this.shuffleState == PlayerShuffleState.SHUFFLE_ON
      ? this.shuffledTracksCurrentIndex
      : this.originalTracksCurrentIndex;
  }

  get isCurrentTrackFirst() {
    const idx = this.currentIndex;

    if (idx === undefined) {
      return true;
    }

    return idx === 0;
  }

  get isCurrentTrackLast() {
    const idx = this.currentIndex;

    if (idx === undefined) {
      return true;
    }

    return idx + 1 === this.orderedTracks.length;
  }

  setShuffleState(shuffleState: PlayerShuffleState) {
    if (this._shuffleState != shuffleState) {
      if (this.player.keepsPlayedOrder && this.currentTrack) {
        this.reorderUpcoming(shuffleState, this.currentTrack);
      } else if (
        this._shuffleState == PlayerShuffleState.SHUFFLE_OFF &&
        shuffleState == PlayerShuffleState.SHUFFLE_ON
      ) {
        // If we turn on shuffling while something is playing (could be paused), we should reshuffle so that the
        // currently playing item is the first track in the queue after shuffling.
        // Turning it off needs nothing here: the shuffled order simply stops being read.
        this.reshuffleTracks();
      }

      this._shuffleState = shuffleState;

      this.recalculateNextTrack();
      this.onShuffleStateChanged.dispatch(shuffleState);
      this.onOrderedTracksChanged.dispatch(this.orderedTracks);
      this.savePlayerState(true);
      nativePlayer.setShuffleMode(shuffleState);
    }
  }

  setRepeatState(repeatState: PlayerRepeatState) {
    if (this._repeatState != repeatState) {
      this._repeatState = repeatState;

      this.recalculateNextTrack();
      this.onRepeatStateChanged.dispatch(repeatState);
      this.savePlayerState(true);
      nativePlayer.setRepeatMode(repeatState);
    }
  }

  debugState(includingTracks: boolean = false) {
    let tracks = '';

    if (includingTracks) {
      tracks = `

PlayerQueueTracks; originalTracks (${this.originalTracks.length}):
${indentString(this.originalTracks.map((t) => t.debugState()).join('\n'))}      

PlayerQueueTracks; shuffledTracks (${this.shuffledTracks.length}):
${indentString(this.shuffledTracks.map((t) => t.debugState()).join('\n'))}      
`.trim();
    }

    return `
RelistenPlayerQueue:
  shuffleState=${this.shuffleState}
  repeatState=${this.repeatState}
  currentIndex=${this.currentIndex}
  currentTrack=${this.currentTrack?.debugState()}
  nextTrack=${this.currentTrack?.debugState()}
  
  originalTracksCurrentIndex=${this.originalTracksCurrentIndex}
  shuffledTracksCurrentIndex=${this.shuffledTracksCurrentIndex}
${indentString(tracks)}
`.trim();
  }

  // endregion

  // region Shuffling
  /**
   * Shuffle for a player that keeps every track through the playing one in
   * place (a Sonos room): the played tracks and `current` stay where they
   * are in both orders, and only the upcoming tracks move. Shuffling keeps
   * playlist groups together and the rest of the current group next;
   * unshuffling puts the upcoming tracks back in their original order, again
   * with the rest of the current group next.
   */
  /**
   * Shuffle on a player that keeps played tracks in place (Sonos), where
   * nothing up to the current track can move. Turning shuffle on shuffles
   * what's left after the current track, plus a new copy of each song before
   * it, so the whole queue plays on in random order even from its last
   * track. Turning it off removes the copies not yet played and puts what's
   * left back in order.
   */
  private reorderUpcoming(shuffleState: PlayerShuffleState, current: PlayerQueueTrack) {
    const ordered = this.orderedTracks;
    const kept = ordered.slice(0, ordered.indexOf(current) + 1);
    const keptIds = new Set(kept.map((track) => track.identifier));
    const currentGroup = groupRuns(this.originalTracks).find((run) => run.includes(current)) ?? [];
    const groupRest = currentGroup.filter((track) => !keptIds.has(track.identifier));
    let upcoming = [
      ...groupRest,
      ...this.originalTracks.filter(
        (track) => !keptIds.has(track.identifier) && !groupRest.includes(track)
      ),
    ];

    if (shuffleState === PlayerShuffleState.SHUFFLE_ON) {
      upcoming = [...upcoming, ...this.replayCopies(kept, current, upcoming)];
      this.originalTracks = [...kept, ...upcoming];
      // Shuffled from the current track, which stays first, so its group's rest follows it.
      const shuffled = shuffleKeepingGroups([current, ...upcoming], current).slice(1);
      this.shuffledTracks = [...kept, ...shuffled];
    } else {
      upcoming = upcoming.filter((track) => !this.replayCopyIds.has(track.identifier));
      this.replayCopyIds.clear();
      this.originalTracks = [...kept, ...upcoming];
    }
    this.recalculateTrackIndexes(current.identifier);
  }

  /**
   * One new occurrence of each song played before `current` that isn't
   * already coming up, in queue order. A copied playlist group stays a group
   * of its own, apart from the original still in the room's history.
   */
  private replayCopies(
    kept: PlayerQueueTrack[],
    current: PlayerQueueTrack,
    upcoming: PlayerQueueTrack[]
  ): PlayerQueueTrack[] {
    const queued = new Set([current, ...upcoming].map((track) => track.sourceTrack.uuid));
    const copiedSegments = new Map<string, string>();
    const copies: PlayerQueueTrack[] = [];

    for (const track of kept) {
      if (queued.has(track.sourceTrack.uuid)) {
        continue;
      }
      queued.add(track.sourceTrack.uuid);

      const copy = track.newOccurrence();
      const segment = track.playlistContext?.segmentInstanceId;
      if (track.playlistContext && segment) {
        const copiedSegment = copiedSegments.get(segment) ?? uuid();
        copiedSegments.set(segment, copiedSegment);
        copy.playlistContext = { ...track.playlistContext, segmentInstanceId: copiedSegment };
      }
      this.replayCopyIds.add(copy.identifier);
      copies.push(copy);
    }
    return copies;
  }

  /**
   * Puts `playedIds` first, in that order, in both the original and shuffled
   * orders, keeping everything else in its order after them. A remote player
   * that keeps played tracks in place (Sonos) asks for this when it moved on
   * before an edit reached it, so the edit stops reordering what has played.
   */
  movePlayedToFront(playedIds: readonly string[]) {
    const played = new Set(playedIds);
    const keepFirst = (tracks: PlayerQueueTrack[]) => [
      ...playedIds.flatMap((id) => tracks.find((track) => track.identifier === id) ?? []),
      ...tracks.filter((track) => !played.has(track.identifier)),
    ];
    const currentIdentifier = this.currentTrack?.identifier;

    this.originalTracks = keepFirst(this.originalTracks);
    this.shuffledTracks = keepFirst(this.shuffledTracks);
    if (currentIdentifier) {
      this.recalculateTrackIndexes(currentIdentifier);
    }
    this.recalculateNextTrack();
    this.onOrderedTracksChanged.dispatch(this.orderedTracks);
    this.savePlayerState(true);
  }

  private reshuffleTracks() {
    if (this.originalTracksCurrentIndex !== undefined) {
      const current = this.originalTracks[this.originalTracksCurrentIndex];
      this.shuffledTracks = shuffleKeepingGroups(this.originalTracks, current);
      this.shuffledTracksCurrentIndex = 0;
    } else {
      this.shuffledTracks = shuffleKeepingGroups(this.originalTracks);
    }
  }

  // endregion

  // region Next track management
  /** Drop cached lookahead when the backend queue is stopped or cleared. */
  public forgetPreparedNextTrack() {
    this._nextTrack = undefined;
    this._nextTrackIndex = undefined;
  }

  public recalculateNextTrack() {
    const prevNextTrack = this._nextTrack;
    const newNextTrackIndex = this.calculateNextTrackIndex();
    const newNextTrack = this.calculateNextTrack();

    this._nextTrackIndex = newNextTrackIndex;
    this._nextTrack = newNextTrack;

    log.debug(
      `[recalculateNextTrack] ${newNextTrack?.identifier}, ${prevNextTrack?.identifier}, ${this.player.playbackIntentStarted}`
    );

    const fade = newNextTrack ? transitionMs(this.currentTrack, newNextTrack) : 0;
    if (newNextTrack?.identifier !== prevNextTrack?.identifier || fade !== this.nextFadeMs) {
      this.nextFadeMs = fade;
      if (newNextTrack) {
        try {
          const stream = newNextTrack.toStreamable(this.player.enableStreamingCache);
          if (fade > 0) stream.crossfadeMs = fade;
          this.player.setNextStream(stream);
        } catch (error) {
          logger.warn('Next queue track has no playable URL; clearing native preload.', error);
          this.player.setNextStream(undefined);
        }
      } else {
        this.player.setNextStream(undefined);
      }
    }
  }

  private calculateNextTrackIndex(): number | undefined {
    if (this.currentIndex === undefined) {
      return undefined;
    }

    if (this.repeatState === PlayerRepeatState.REPEAT_TRACK) {
      return this.currentIndex;
    }

    const maybeNextIndex = this.currentIndex + 1;

    if (maybeNextIndex < this.orderedTracks.length) {
      return maybeNextIndex;
    }

    if (this.repeatState === PlayerRepeatState.REPEAT_QUEUE) {
      return 0;
    } else if (this.repeatState === PlayerRepeatState.REPEAT_OFF) {
      return undefined;
    }

    return undefined;
  }

  private calculateNextTrack(): PlayerQueueTrack | undefined {
    const nextTrackIndex = this.calculateNextTrackIndex();

    if (nextTrackIndex !== undefined) {
      return this.orderedTracks[nextTrackIndex];
    }

    return undefined;
  }

  // endregion

  // region Cleanup
  private clearCurrentTrack() {
    this.originalTracksCurrentIndex = undefined;
    this.shuffledTracksCurrentIndex = undefined;
  }

  /**
   * A queue at rest with tracks always has one selected, so the player never
   * shows tracks with nothing playing. With none selected, this selects
   * `preferredIdentifier` if the queue holds it, else the first track,
   * stopped: listeners hear of it, and no native stream is prepared until an
   * explicit Play. An empty queue announces no selection.
   *
   * `replaceQueue` without a start index is the one brief exception (see the
   * comment there): its caller starts playback right after.
   */
  ensureSelection(preferredIdentifier?: string) {
    if (this.currentTrack) {
      return;
    }
    const track =
      this.orderedTracks.find((entry) => entry.identifier === preferredIdentifier) ??
      this.orderedTracks[0];
    if (track) {
      this.recalculateTrackIndexes(track.identifier);
    }
    this.forgetPreparedNextTrack();
    this.onCurrentTrackChanged.dispatch(track);
  }

  // endregion

  // region Native player listeners
  private addedPlayerListeners = false;

  addPlayerListeners() {
    if (this.addedPlayerListeners) {
      return;
    }

    addPlayerListeners();
    currentTrackIdentifier.addListener(this.onCurrentTrackIdentifierChanged);

    this.addedPlayerListeners = true;
  }

  removePlayerListeners() {
    if (!this.addedPlayerListeners) {
      return;
    }

    currentTrackIdentifier.removeListener(this.onCurrentTrackIdentifierChanged);

    this.addedPlayerListeners = false;
  }

  public onCurrentTrackIdentifierChanged = (newIdentifier?: string) => {
    log.debug(`onCurrentTrackIdentifierChanged newIdentifier=${newIdentifier}`);

    if (!newIdentifier) {
      log.debug(`onCurrentTrackIdentifierChanged ignored because newIdentifier=${newIdentifier}`);

      // prevent the player bottom bar UI from disappearing. always show whatever was last playing
      return;
    }

    const match = this.originalTracks.find((t) => t.identifier === newIdentifier);

    if (match === undefined) {
      log.debug(
        `onCurrentTrackIdentifierChanged ignored because newIdentifier=${newIdentifier} not found in the list of identifiers`
      );

      // prevent the player bottom bar UI from disappearing. always show whatever was last playing
      return;
    }

    this.clearCurrentTrack();

    this.prevNextTrackIndexIntentOffset = 0;
    this.recalculateTrackIndexes(newIdentifier);
    this.currentTrackPlaybackStartedAt = new Date();

    this.recalculateNextTrack();
    this.onCurrentTrackChanged.dispatch(this.currentTrack);
    this.savePlayerState(true);
  };

  private recalculateTrackIndexes(newIdentifier: string) {
    this.clearCurrentTrack();
    for (let i = 0; i < this.originalTracks.length; i++) {
      const originalTrack = this.originalTracks[i];
      const shuffledTrack = this.shuffledTracks[i];

      if (originalTrack.identifier == newIdentifier) {
        this.originalTracksCurrentIndex = i;
      }

      if (shuffledTrack.identifier == newIdentifier) {
        this.shuffledTracksCurrentIndex = i;
      }

      if (
        this.originalTracksCurrentIndex !== undefined &&
        this.shuffledTracksCurrentIndex !== undefined
      ) {
        break;
      }
    }
  }
  // endregion

  // region Player state serialization
  private checkpointTimer: ReturnType<typeof setTimeout> | undefined;
  private restoring = false;
  private checkpointDepth = 0;
  private lastWrittenState?: string;

  /** Lifecycle notifications before startup restore must not erase a saved queue. */
  public flushPlayerState() {
    if (this.originalTracks.length > 0) {
      this.savePlayerState(true);
    }
  }

  /** Selection and timing must cross the Realm boundary together. */
  public applyPlaybackCheckpoint(apply: () => void, immediate: boolean) {
    this.checkpointDepth += 1;
    try {
      apply();
    } finally {
      this.checkpointDepth -= 1;
    }
    this.savePlayerState(immediate);
  }

  public savePlayerState(immediate = false) {
    if (this.restoring || this.checkpointDepth > 0) {
      return;
    }
    if (immediate) {
      if (this.checkpointTimer !== undefined) {
        clearTimeout(this.checkpointTimer);
      }
      this.checkpointTimer = undefined;
      this.writePlayerState();
    } else if (this.checkpointTimer === undefined) {
      // Never postpone an existing deadline when more progress or queue edits arrive.
      this.checkpointTimer = setTimeout(() => {
        this.checkpointTimer = undefined;
        this.writePlayerState();
      }, 5000);
    }
  }

  private writePlayerState() {
    if (!realm) {
      return;
    }
    const track = this.currentTrack;
    const progress = track ? this.player.checkpointProgress(track.identifier) : undefined;
    const duration = progress?.duration ?? track?.playbackDuration;
    const state: Omit<PlayerStateProps, 'lastUpdatedAt'> = {
      queueEntries: this.originalTracks.map((track) => ({
        id: track.identifier,
        sourceTrackUuid: track.sourceTrack.uuid,
        playlistId: track.playlistContext?.playlistId ?? null,
        entryId: track.playlistContext?.entryId ?? null,
        segmentInstanceId: track.playlistContext?.segmentInstanceId ?? null,
        startMs: track.playlistContext?.startMs ?? null,
        endMs: track.playlistContext?.endMs ?? null,
        crossfadeMs: track.playlistContext?.crossfadeMs ?? null,
      })),
      shuffleOrder:
        this.shuffleState === PlayerShuffleState.SHUFFLE_ON
          ? { entryIds: this.shuffledTracks.map((track) => track.identifier) }
          : null,
      repeatMode: this.repeatState,
      checkpoint: track
        ? {
            entryId: track.identifier,
            elapsedSeconds: progress?.elapsed ?? 0,
            durationSeconds: duration != null && duration > 0 ? duration : null,
          }
        : null,
    };
    const fingerprint = JSON.stringify(state);
    if (fingerprint === this.lastWrittenState) {
      return;
    }
    PlayerState.upsert(realm, { ...state, lastUpdatedAt: new Date() });
    this.lastWrittenState = fingerprint;
    logger.debug('Saved playback checkpoint', JSON.stringify(state.checkpoint));
  }

  public async restorePlayerState(realm: Realm) {
    this.player.prepareForPlayerStateRestore();
    const playerState = PlayerState.defaultObject(realm);

    if (!playerState) {
      logger.debug('No player state found to restore');
      return;
    }

    this.restoring = true;
    try {
      const tracksByEntryId = this.loadSavedQueueTracks(realm, playerState);
      this.restoreQueueOrder(playerState, tracksByEntryId);
      this.restoreSelection(playerState.checkpoint, tracksByEntryId);

      if (tracksByEntryId.size < playerState.queueEntries.length) {
        logger.warn(
          'Persisted player state referenced invalid queue tracks; rewriting sanitized state'
        );
      }
    } catch (error) {
      logger.warn('Failed to restore persisted player state; clearing saved queue', error);
      PlayerState.clear(realm);
      this.replaceQueue([], undefined);
    } finally {
      this.restoring = false;
      this.savePlayerState(true);
    }
  }

  private loadSavedQueueTracks(realm: Realm, saved: PlayerState) {
    const sourceUuids = saved.queueEntries.map((entry) => entry.sourceTrackUuid);
    const catalog = groupByUuid([
      ...realm.objects(SourceTrack).filtered('uuid in $0', sourceUuids),
    ]);
    const tracksByEntryId = new Map<string, PlayerQueueTrack>();

    for (const entry of saved.queueEntries) {
      const sourceTrack = catalog[entry.sourceTrackUuid];
      if (!sourceTrack) {
        continue;
      }
      try {
        const track = PlayerQueueTrack.fromSourceTrack(sourceTrack);
        track.identifier = entry.id;
        if (entry.playlistId && entry.entryId && entry.segmentInstanceId) {
          track.playlistContext = {
            playlistId: entry.playlistId,
            entryId: entry.entryId,
            segmentInstanceId: entry.segmentInstanceId,
            startMs: entry.startMs ?? undefined,
            endMs: entry.endMs ?? undefined,
            crossfadeMs: entry.crossfadeMs ?? undefined,
          };
        }
        tracksByEntryId.set(entry.id, track);
      } catch (error) {
        logger.warn('Skipping invalid persisted queue track during restore', {
          error,
          sourceTrackUuid: entry.sourceTrackUuid,
        });
      }
    }
    return tracksByEntryId;
  }

  private restoreQueueOrder(saved: PlayerState, tracksByEntryId: Map<string, PlayerQueueTrack>) {
    // Restore keeps occurrence IDs; replacing a queue renews them to reject old callbacks.
    this.player.cancelPendingPlayRequests('restorePlayerState');
    this.originalTracks = [...tracksByEntryId.values()];
    this.shuffledTracks = [...this.originalTracks];
    this._shuffleState = PlayerShuffleState.SHUFFLE_OFF;
    if (saved.shuffleOrder) {
      this.shuffledTracks = saved.shuffleOrder.entryIds
        .map((id) => tracksByEntryId.get(id))
        .filter((track): track is PlayerQueueTrack => track !== undefined);
      this._shuffleState = PlayerShuffleState.SHUFFLE_ON;
    }
    this._repeatState = saved.repeatMode;
    this.clearCurrentTrack();
    this.prevNextTrackIndexIntentOffset = 0;

    this.onShuffleStateChanged.dispatch(this.shuffleState);
    this.onRepeatStateChanged.dispatch(this.repeatState);
    nativePlayer.setShuffleMode(this.shuffleState);
    nativePlayer.setRepeatMode(this.repeatState);
    this.onOrderedTracksChanged.dispatch(this.orderedTracks);
  }

  private restoreSelection(
    checkpoint: PlayerCheckpointProps | null,
    tracksByEntryId: Map<string, PlayerQueueTrack>
  ) {
    if (!checkpoint) {
      // A queue saved without a selection gets one, stopped at its first track.
      this.ensureSelection();
      return;
    }

    const selectedTrack = tracksByEntryId.get(checkpoint.entryId);
    const track = selectedTrack ?? this.orderedTracks[0];
    if (track) {
      this.recalculateTrackIndexes(track.identifier);
      this.onCurrentTrackChanged.dispatch(track);
    }

    // Selection listeners must not prepare a native stream before an explicit Play.
    this.forgetPreparedNextTrack();
    if (!track) {
      return;
    }

    // A missing selected source cannot transfer its timing to the fallback entry.
    let elapsed = 0;
    let savedDuration: number | null | undefined;
    if (selectedTrack) {
      elapsed = Math.max(0, checkpoint.elapsedSeconds);
      savedDuration = checkpoint.durationSeconds;
    }
    const duration = [savedDuration, track.playbackDuration].find(
      (candidate) => candidate != null && Number.isFinite(candidate) && candidate > 0
    );
    let percent = 0;
    if (duration != null) {
      elapsed = Math.min(elapsed, duration);
      percent = elapsed / duration;
    }
    const progress = { elapsed, duration: duration ?? 0, percent };
    void this.player.seekToTime(elapsed);
    this.player.progress = progress;
    sharedStateProgress.setState(progress);
  }
  // endregion
}

/**
 * The track to select in an adopted remote queue: the one the room says is
 * playing, if this reading of its queue holds it. A reading can trail the
 * room's playing track by a moment, so otherwise the phone keeps its own
 * selection until the next reading corrects it. Undefined when neither is
 * held; the queue then selects its first track (`ensureSelection`).
 */
function remoteSelection(
  tracks: readonly PlayerQueueTrack[],
  roomIdentifier: string | undefined,
  previousIdentifier: string | undefined
): string | undefined {
  const held = (identifier: string | undefined) =>
    identifier !== undefined && tracks.some((track) => track.identifier === identifier);

  if (held(roomIdentifier)) {
    return roomIdentifier;
  }
  return held(previousIdentifier) ? previousIdentifier : undefined;
}
