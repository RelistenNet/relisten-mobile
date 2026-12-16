import { isTrimmed } from '@/relisten/playlists/playlist_ranges';
import {
  nativePlayer,
  RelistenErrorEvent,
  RelistenPlaybackState,
  RelistenPlaybackSnapshot,
  RelistenRemoteControlEvent,
  RelistenTrackStreamingCacheCompleteEvent,
} from '@/modules/relisten-audio-player';
import {
  activeTrackDownloadProgress,
  currentTrackIdentifier,
  latestError,
  PlaybackContextProgress,
  PlaybackSource,
  isRemotePlayback,
  playbackSource,
  progress as sharedStateProgress,
  remoteControlEvent,
  state,
  trackStreamingCacheComplete,
} from '@/relisten/player/shared_state';
import { addPlayerListeners } from '@/relisten/player/native_playback_state_hooks';
import { PlayerQueueTrack, RelistenPlayerQueue } from '@/relisten/player/relisten_player_queue';
import { EventSource } from '@/relisten/util/event_source';
import { DownloadManager } from '@/relisten/offline/download_manager';
import { showToast } from '@/relisten/components/toast';
import { log } from '@/relisten/util/logging';
import { indentString } from '@/relisten/util/string_indent';
import { sharedStatsigClient, trackPlaybackErrorEvent } from '@/relisten/events';
import {
  NativePlaybackDriver,
  PlaybackDriver,
  PlaybackQueueContext,
} from '@/relisten/player/playback_driver';
import { shouldStartStalledTimerForSeek } from '@/relisten/player/seek_stall_policy';

const logger = log.extend('player');

enum PlayRequestPhase {
  WaitingToIssue,
  Issued,
  AwaitingConfirmation,
}

interface PlayRequest {
  identifier: string;
  seekToTime?: number;
  version: number;
  phase: PlayRequestPhase;
  failed: boolean;
}

interface QueuedPlayRequest {
  identifier: string;
  seekToTime?: number;
}

export interface RelistenPlayerReportTrackEvent {
  playbackStartedAt: Date;
  playerQueueTrack: PlayerQueueTrack;
  /**
   * Set for a play heard on a Sonos room. The account records those itself
   * from Sonos's reports, so the phone sends the event to Last.fm and
   * Statsig but writes no history row.
   */
  output?: 'sonos';
}

// Coordinates queue selection and native playback requests. Track and timing events
// are checked against the active request before they reach shared UI state.
export class RelistenPlayer {
  static DEFAULT_INSTANCE = new RelistenPlayer();

  dispose() {
    this.queue.flushPlayerState();
    this.removePlayerListeners();
  }

  private _queue: RelistenPlayerQueue = new RelistenPlayerQueue(this);

  private _state: RelistenPlaybackState = RelistenPlaybackState.Stopped;
  private _stalledTimer: number | undefined = undefined;

  private nativeDriver = new NativePlaybackDriver();
  private playbackDriver: PlaybackDriver = this.nativeDriver;
  /** Timing for the confirmed queue track. Shared UI progress can preview a requested track. */
  public progress: PlaybackContextProgress | undefined = undefined;
  /** `progress` was set by a track change, not sampled from playback. */
  private progressIsPlaceholder = false;
  /** Scrubbed past the play threshold while paused; it counts when playback resumes. */
  private pausedCrossingPending = false;

  // region Public API
  onStateChanged = new EventSource<RelistenPlaybackState>();
  onShouldReportTrack = new EventSource<RelistenPlayerReportTrackEvent>();

  public enableStreamingCache: boolean = true;
  public playbackIntentStarted: boolean = false;
  // When true, it means the native player should be fully initialized
  public initialPlaybackStarted: boolean = false;

  get state() {
    this.addPlayerListeners();

    return this._state;
  }

  get canRestorePlayerState() {
    const state = this.state;
    return (
      this._queue.orderedTracks.length === 0 &&
      !this.playbackIntentStarted &&
      !this.initialPlaybackStarted &&
      (state === RelistenPlaybackState.Stopped || state === RelistenPlaybackState.Paused)
    );
  }

  prepareForPlayerStateRestore() {
    if (this.canRestorePlayerState && this._state === RelistenPlaybackState.Paused) {
      // An empty native player can announce Paused before JS restores its queue.
      // The restored position must start a stream, rather than resume a nonexistent one.
      state.setState(RelistenPlaybackState.Stopped);
    }
  }

  get queue() {
    this.addPlayerListeners();

    return this._queue;
  }

  getNativePlaybackDriver() {
    return this.nativeDriver;
  }

  // region Outputs
  //
  // The player plays through one driver at a time: the phone's own, or a
  // remote one (a Chromecast or a Sonos room). Only these two methods change
  // it. Only the driver holding the player can hand it to the phone, so an
  // output that lost the player can't pull it away from the one that replaced it.

  /**
   * Plays through a remote driver. A remote driver it replaces is told
   * (`PlaybackDriver.released`) and stops its own output.
   *
   * The phone's stream stops rather than pauses: a paused stream keeps its
   * buffered audio and its lock-screen and notification controls, and their
   * Play would start the phone under the remote player. The queue and the
   * remote player's progress stay here, so the phone can resume from them.
   */
  routeToRemote(driver: PlaybackDriver) {
    const previous = this.playbackDriver;
    if (previous === driver) {
      return;
    }

    this.switchDriver(driver);
    if (previous !== this.nativeDriver) {
      previous.released?.();
    }
    void this.nativeDriver.stop();
    activeTrackDownloadProgress.setState({ downloadedBytes: 0, totalBytes: 1, percent: 0 });
  }

  /**
   * Gives the player back to the phone, if `driver` still holds it, and
   * returns whether it did. The phone's stream stopped when the remote player
   * took over, so the player is Stopped and the next Play starts a stream.
   * A track the listener chose that the remote player hadn't confirmed yet
   * stays selected, so the phone carries on with it.
   */
  releaseRemote(driver: PlaybackDriver): boolean {
    if (this.playbackDriver !== driver) {
      return false;
    }

    // `switchDriver` cancels the unconfirmed request, which shows the confirmed track again.
    const chosen = this.shownTrackIdentifier;
    this.switchDriver(this.nativeDriver);
    state.setState(RelistenPlaybackState.Stopped);
    if (chosen !== undefined && chosen !== currentTrackIdentifier.lastState()) {
      currentTrackIdentifier.setState(chosen);
    }
    return true;
  }

  /**
   * Requests issued through the old driver are cancelled: their confirmation
   * would have come from the old output. The new output's first progress is
   * a baseline for counting plays, not a crossing (`countPlay`).
   */
  private switchDriver(driver: PlaybackDriver) {
    logger.debug(`Switching playback driver to ${driver.name}`);
    this.cancelPendingPlayRequests('outputChanged');
    // Until the new output reports, its controls and the saved queue still
    // need the last confirmed position, expressed in the new output's time.
    const track = this.queue.currentTrack;
    const position = track && this.progressForOutput(track.identifier, driver.source);
    this.playbackDriver = driver;
    playbackSource.setState(driver.source);
    if (position && position !== this.progress) {
      this.progress = position;
      sharedStateProgress.setState(position);
    }
    this.progressIsPlaceholder = true;
    this.pausedCrossingPending = false;
    this.queue.flushPlayerState();
  }

  // endregion

  /** Whether the player keeps played tracks in place (see `PlaybackDriver.keepsPlayedOrder`). */
  get keepsPlayedOrder(): boolean {
    return this.playbackDriver.keepsPlayedOrder;
  }

  /**
   * Whether the driver moved on from the selected occurrence rather than let
   * the queue remove it (see `PlaybackDriver.moveOnFromSelected`).
   */
  moveOnFromSelected(identifier: string): boolean {
    return this.playbackDriver.moveOnFromSelected?.(identifier) ?? false;
  }

  setNextStream(streamable?: ReturnType<PlayerQueueTrack['toStreamable']>) {
    this.playbackDriver.setNextStream(streamable);
  }

  /**
   * Whether audio is playing or about to: buffering, or a Play not yet
   * confirmed by native playback (the state stays Paused or Stopped for a
   * moment after Play is pressed).
   */
  get isPlayingOrStarting() {
    return (
      this.state === RelistenPlaybackState.Playing ||
      this.state === RelistenPlaybackState.Stalled ||
      this.activePlayRequest !== undefined ||
      this.nextPlayRequest !== undefined
    );
  }

  /** Where a still-pending play of `identifier` was asked to start, in seconds. */
  pendingSeekToTime(identifier: string): number | undefined {
    const pending = [this.nextPlayRequest, this.activePlayRequest].find(
      (request) => request?.identifier === identifier
    );
    return pending?.seekToTime;
  }

  /**
   * The track the listener sees as playing. A tapped track shows before
   * native playback confirms it, so while that play is pending it is the
   * requested track, not the queue's selection.
   */
  get shownTrackIdentifier(): string | undefined {
    return this.requestedTrackIdentifier ?? this._queue.currentTrack?.identifier;
  }

  togglePauseResume() {
    this.addPlayerListeners();

    if (this.state === RelistenPlaybackState.Playing) {
      this.pause();
      return;
    }

    this.resume();
  }

  resume() {
    this.addPlayerListeners();

    if (this.state === RelistenPlaybackState.Stopped) {
      const index = this.queue.currentIndex ?? 0;
      const track = this.queue.orderedTracks[index];
      if (track) {
        const seekToTime = this.checkpointProgress(track.identifier)?.elapsed;
        this.playTrackAtIndex(index, seekToTime);
      }

      return;
    }

    state.setState(RelistenPlaybackState.Playing);
    this.playbackDriver.resume().then(() => {});
  }

  pause() {
    this.addPlayerListeners();

    if (
      this.activePlayRequest &&
      this.activePlayRequest.phase !== PlayRequestPhase.WaitingToIssue
    ) {
      // An issued stream may still confirm; Pause cancels only the queued successor.
      this.nextPlayRequest = undefined;
      this.requestedTrackIdentifier = this.activePlayRequest.identifier;
    } else {
      this.cancelPendingPlayRequests('pause');
    }
    this.clearStalledTimer();
    state.setState(RelistenPlaybackState.Paused);
    this.queue.flushPlayerState();
    this.playbackDriver.pause().then(() => this.queue.flushPlayerState());
  }

  private currentlyProcessingPlayRequest: Promise<void> | undefined = undefined;
  private nextPlayRequest?: QueuedPlayRequest;
  private playRequestVersion = 0;
  private activePlayRequest?: PlayRequest;
  private requestedTrackIdentifier?: string;

  /**
   * Changes with every play, skip, or stop. Work that finishes later (such as a
   * catalog check after an error) acts only if no newer command has been given.
   */
  get playCommandVersion(): number {
    return this.playRequestVersion;
  }

  private get requestedTrackIndex(): number | undefined {
    const index = this._queue.orderedTracks.findIndex(
      (track) => track.identifier === this.requestedTrackIdentifier
    );
    return index >= 0 ? index : undefined;
  }

  public cancelPendingPlayRequests(reason: string) {
    const currentTrack = this._queue.currentTrack;
    const previewIdentifier = this.activePlayRequest?.identifier;
    const hasUnconfirmedPreview =
      previewIdentifier !== undefined && previewIdentifier !== currentTrack?.identifier;
    const confirmedProgress = this.progress;
    this.playRequestVersion += 1;
    this.currentlyProcessingPlayRequest = undefined;
    this.activePlayRequest = undefined;
    this.nextPlayRequest = undefined;
    this.requestedTrackIdentifier = undefined;

    if (hasUnconfirmedPreview && currentTrack) {
      // Restore the UI without publishing native identity or preparing another stream.
      this._queue.onCurrentTrackChanged.dispatch(currentTrack);
      if (confirmedProgress) {
        sharedStateProgress.setState(confirmedProgress);
      }
    } else if (hasUnconfirmedPreview) {
      // A new queue's first track never started. It stays selected, stopped,
      // rather than leaving a queue with tracks and nothing to show.
      this._queue.ensureSelection(previewIdentifier);
    }
    logger.debug('cancelPendingPlayRequests', {
      reason,
      playRequestVersion: this.playRequestVersion,
    });
  }

  private maybeStartNextPlayRequest() {
    this.currentlyProcessingPlayRequest = undefined;
    this.activePlayRequest = undefined;

    if (!this.nextPlayRequest) {
      this.requestedTrackIdentifier = undefined;
      return false;
    }

    const playRequest = this.nextPlayRequest;
    this.nextPlayRequest = undefined;
    const index = this._queue.orderedTracks.findIndex(
      (track) => track.identifier === playRequest.identifier
    );
    if (index < 0) {
      this.requestedTrackIdentifier = undefined;
      return false;
    }
    logger.debug('starting deferred play request', {
      identifier: playRequest.identifier,
      index,
      seekToTime: playRequest.seekToTime,
      playRequestVersion: this.playRequestVersion,
    });
    this.playTrackAtIndex(index, playRequest.seekToTime);

    return true;
  }

  /** A completion may release only the processing slot that it originally owned. */
  private finishPlayRequest(request: Promise<void>) {
    if (this.currentlyProcessingPlayRequest !== request) {
      return;
    }
    if (this.activePlayRequest?.failed && !this.nextPlayRequest) {
      this.cancelPendingPlayRequests('failedPlay');
    } else {
      this.maybeStartNextPlayRequest();
    }
  }

  /**
   * Stops before an edit removes a selected or requested occurrence. Returns
   * whether it stopped playback, which also cancels any play still pending.
   */
  onQueueTrackRemoving(identifier: string): boolean {
    const affected =
      identifier === this._queue.currentTrack?.identifier ||
      identifier === this.activePlayRequest?.identifier ||
      identifier === this.nextPlayRequest?.identifier;
    if (affected) {
      void this.stop();
    }
    return affected;
  }

  playTrackAtIndex(index: number, seekToTime?: number) {
    this.playbackIntentStarted = true;

    const newIndex = Math.max(0, Math.min(index, this.queue.orderedTracks.length - 1));
    const playRequestVersion = ++this.playRequestVersion;
    const track = this.queue.orderedTracks[newIndex];
    this.requestedTrackIdentifier = track.identifier;
    logger.debug('playTrackAtIndex requested', {
      index,
      newIndex,
      identifier: track?.identifier,
      seekToTime,
      currentlyProcessingPlayRequest: !!this.currentlyProcessingPlayRequest,
      playRequestVersion,
      requestedTrackIndex: this.requestedTrackIndex,
    });

    if (this.currentlyProcessingPlayRequest) {
      this.nextPlayRequest = { identifier: track.identifier, seekToTime };
      logger.debug('Queued play request behind current transition', {
        index: newIndex,
        seekToTime,
        identifier: track.identifier,
        playRequestVersion,
      });
      return;
    }

    if (
      track.identifier === this.queue.currentTrack?.identifier &&
      this.initialPlaybackStarted &&
      this.state == RelistenPlaybackState.Playing
    ) {
      logger.debug('Requested track matches current track, seeking within the current item');
      const seek = seekToTime === undefined ? this.seekTo(0) : this.seekToTime(seekToTime);
      const request: Promise<void> = seek
        .then(() => this.finishPlayRequest(request))
        .catch((error) => {
          this.finishPlayRequest(request);
          throw error;
        });
      this.currentlyProcessingPlayRequest = request;
      return;
    }

    // Record the target before publishing its timing, so late events from the previous track are rejected.
    this.activePlayRequest = {
      identifier: track.identifier,
      seekToTime,
      version: playRequestVersion,
      phase: PlayRequestPhase.WaitingToIssue,
      failed: false,
    };
    this.optimisticallyUpdateCurrentTrack(track, seekToTime);

    let pausePromise = Promise.resolve();

    // stop any playing sound while the next http request is buffering
    if (this.state !== RelistenPlaybackState.Stopped && this.playbackDriver.pausesBeforeSwitching) {
      pausePromise = this.playbackDriver.pause();
    }
    this.startStalledTimer();

    const request: Promise<void> = pausePromise
      .then(() => {
        if (this.currentlyProcessingPlayRequest !== request) {
          return;
        }
        if (playRequestVersion !== this.playRequestVersion || this.nextPlayRequest) {
          this.finishPlayRequest(request);
          return;
        }

        // Queue edits can move this occurrence while native pause is pending.
        const orderedTracks = this._queue.orderedTracks;
        const startIndex = orderedTracks.findIndex(
          (entry) => entry.identifier === track.identifier
        );
        if (startIndex < 0) {
          this.finishPlayRequest(request);
          return;
        }
        const queueContext: PlaybackQueueContext = {
          orderedTracks,
          startIndex,
          startTimeMs: seekToTime !== undefined ? seekToTime * 1000.0 : undefined,
          repeatState: this.queue.repeatState,
          shuffleState: this.queue.shuffleState,
          autoplay: true,
        };
        logger.debug('Issuing play request', {
          identifier: track.identifier,
          playRequestVersion,
          queueLength: queueContext.orderedTracks.length,
          startIndex: queueContext.startIndex,
        });
        this.activePlayRequest = {
          identifier: track.identifier,
          seekToTime,
          version: playRequestVersion,
          phase: PlayRequestPhase.Issued,
          failed: false,
        };
        // Even a stopped selection needs a new confirmation to prepare its successor.
        currentTrackIdentifier.setState(undefined);
        return this.playbackDriver.play(
          track.toStreamable(this.enableStreamingCache),
          queueContext
        );
      })
      .then(() => {
        if (
          this.currentlyProcessingPlayRequest === request &&
          this.activePlayRequest?.version === playRequestVersion
        ) {
          this.activePlayRequest.phase = PlayRequestPhase.AwaitingConfirmation;
          if (
            this.activePlayRequest.failed ||
            this.activePlayRequest.identifier === currentTrackIdentifier.lastState()
          ) {
            this.finishPlayRequest(request);
          }
        }
      })
      .catch((error) => {
        this.finishPlayRequest(request);
        throw error;
      });
    this.currentlyProcessingPlayRequest = request;

    // no need to recalculateNextTrack because currentTrackIdentifier.setState listeners will handle that
  }

  async stop() {
    this.addPlayerListeners();
    this.queue.flushPlayerState();
    this.cancelPendingPlayRequests('stop');
    this._queue.forgetPreparedNextTrack();
    this.clearStalledTimer();

    state.setState(RelistenPlaybackState.Stopped);
    await this.playbackDriver.stop();
  }

  next() {
    this.addPlayerListeners();

    const baseIndex = this.requestedTrackIndex ?? this.queue.currentIndex;

    if (baseIndex === undefined) {
      return;
    }

    const targetIndex = Math.min(baseIndex + 1, this.queue.orderedTracks.length - 1);

    if (targetIndex === baseIndex) {
      logger.debug('next requested at queue end, ignoring', {
        baseIndex,
        currentIndex: this.queue.currentIndex,
        requestedTrackIndex: this.requestedTrackIndex,
      });
      return;
    }

    this.playbackIntentStarted = true;
    this.startStalledTimer();

    logger.debug('next requested', {
      baseIndex,
      targetIndex,
      currentIndex: this.queue.currentIndex,
      requestedTrackIndex: this.requestedTrackIndex,
    });

    this.playTrackAtIndex(targetIndex);
  }

  previous() {
    this.addPlayerListeners();

    const baseIndex = this.requestedTrackIndex ?? this.queue.currentIndex;

    if (baseIndex === undefined) {
      return;
    }

    const targetIndex = Math.max(baseIndex - 1, 0);

    if (targetIndex === baseIndex) {
      return;
    }

    this.playbackIntentStarted = true;
    this.startStalledTimer();

    logger.debug('previous requested', {
      baseIndex,
      targetIndex,
      currentIndex: this.queue.currentIndex,
      requestedTrackIndex: this.requestedTrackIndex,
    });

    this.playTrackAtIndex(targetIndex);
  }

  back() {
    this.addPlayerListeners();

    if (this.progress && (this.progress.elapsed > 5 || this.queue.currentIndex === 0)) {
      this.seekTo(0).then(() => {});
      return;
    }

    this.previous();
  }

  prepareAudioSession() {
    this.addPlayerListeners();

    nativePlayer.prepareAudioSession();
  }

  /** Seek to a fraction (0-1), preserving pause and retaining a stopped track's position. */
  seekTo(pct: number): Promise<void> {
    this.addPlayerListeners();
    const duration = this.seekDuration;
    const percent = Math.max(0, Math.min(1, pct));
    return this.prepareSeek(percent * duration, duration)
      ? this.playbackDriver.seekTo(percent)
      : Promise.resolve();
  }

  /** Seek in seconds without resuming. The next Play uses a stopped track's selected position. */
  seekToTime(time: number): Promise<void> {
    this.addPlayerListeners();
    // Restore and Cast handoff can supply a position before native duration is known.
    const elapsed = Math.max(0, time);
    return this.prepareSeek(elapsed, this.seekDuration)
      ? this.playbackDriver.seekToTime(elapsed * 1000.0)
      : Promise.resolve();
  }

  private get seekDuration() {
    return (
      sharedStateProgress.lastState()?.duration ?? this.queue.currentTrack?.playbackDuration ?? 100
    );
  }

  /** Publish the seek and report whether the active driver can apply it now. */
  private prepareSeek(elapsed: number, duration: number): boolean {
    const progress = { elapsed, duration, percent: duration > 0 ? elapsed / duration : 0 };
    const pendingIdentifier = this.activePlayRequest?.identifier;
    if (pendingIdentifier !== undefined) {
      const pendingIndex = this.queue.orderedTracks.findIndex(
        (track) => track.identifier === pendingIdentifier
      );
      const hasNewerSelection =
        this.nextPlayRequest !== undefined && this.nextPlayRequest.identifier !== pendingIdentifier;
      if (pendingIndex < 0 || hasNewerSelection) {
        return false;
      }

      // The pending pause/play can overwrite a direct seek, even after track confirmation.
      // Let the command owner finish before applying the latest position to its target.
      sharedStateProgress.setState(progress);
      this.playTrackAtIndex(pendingIndex, elapsed);
      return false;
    }

    sharedStateProgress.setState(progress);
    // An explicit seek is a checkpoint even when native progress is suppressed while buffering.
    this.progress = progress;
    this.queue.savePlayerState(true);

    if (shouldStartStalledTimerForSeek(this.state)) {
      this.startStalledTimer();
    }
    return this.state !== RelistenPlaybackState.Stopped;
  }

  debugState() {
    return `
RelistenPlayer
  state=${this.state}
  
${indentString(this.queue.debugState(true))}
    `.trim();
  }

  // endregion

  private optimisticallyUpdateCurrentTrack(track: PlayerQueueTrack, seekToTime?: number) {
    const elapsed = seekToTime ?? 0;
    const catalogDuration = track.playbackDuration;
    const duration =
      (track.identifier === this.queue.currentTrack?.identifier
        ? this.progress?.duration
        : undefined) ?? (catalogDuration != null && catalogDuration > 0 ? catalogDuration : 100);

    sharedStateProgress.setState({
      elapsed,
      duration,
      percent: duration > 0 ? elapsed / duration : 0,
    });

    // Do NOT use onCurrentTrackIdentifierChanged because that will also recalculate the next track.
    this.queue.onCurrentTrackChanged.dispatch(track);

    activeTrackDownloadProgress.setState({
      downloadedBytes: 0,
      totalBytes: 1,
      percent: 0.0,
    });
  }

  private startStalledTimer() {
    logger.debug('starting stall timer');

    this.clearStalledTimer();

    this._stalledTimer = setTimeout(() => {
      if (this.state != RelistenPlaybackState.Playing) {
        logger.debug(
          `hit stalledTimer, setting state to stalled because current state is ${this.state}`
        );
        state.setState(RelistenPlaybackState.Stalled);
      } else {
        logger.debug(`hit stalledTimer, but state is ${this.state}`);
      }
    }, 250) as unknown as number;
  }

  private clearStalledTimer() {
    if (this._stalledTimer !== undefined) {
      clearTimeout(this._stalledTimer);
      this._stalledTimer = undefined;
    }
  }

  // region Player event handling
  private addedPlayerListeners = false;
  private nativeSnapshotListener?: ReturnType<typeof nativePlayer.addPlaybackSnapshotListener>;
  private nativeSessionId?: string;
  private retiredNativeSessions = new Set<string>();
  private nativeSequence = -1;
  private confirmedTrackIdentifier?: string;
  /** Register once per player; dispose removes these listeners. */
  private addPlayerListeners() {
    if (this.addedPlayerListeners) {
      return;
    }

    addPlayerListeners();
    state.addListener(this.onNativePlayerStateChanged);
    latestError.addListener(this.onNativePlayerError);
    remoteControlEvent.addListener(this.onRemoteControlEvent);
    trackStreamingCacheComplete.addListener(this.onTrackStreamingCacheComplete);
    sharedStateProgress.addListener(this.onProgress);
    this._queue.onCurrentTrackChanged.addListener(this.onQueueTrackChanged);
    this._queue.addPlayerListeners();
    currentTrackIdentifier.addListener(this.onCurrentTrackIdentifierChanged);
    // This listener publishes state, selection and timing from the same native observation.
    this.nativeSnapshotListener = nativePlayer.addPlaybackSnapshotListener(this.onNativeSnapshot);

    this.addedPlayerListeners = true;
  }

  private removePlayerListeners() {
    if (!this.addedPlayerListeners) {
      return;
    }

    state.removeListener(this.onNativePlayerStateChanged);
    latestError.removeListener(this.onNativePlayerError);
    remoteControlEvent.removeListener(this.onRemoteControlEvent);
    trackStreamingCacheComplete.removeListener(this.onTrackStreamingCacheComplete);
    sharedStateProgress.removeListener(this.onProgress);
    this._queue.onCurrentTrackChanged.removeListener(this.onQueueTrackChanged);
    currentTrackIdentifier.removeListener(this.onCurrentTrackIdentifierChanged);
    this._queue.removePlayerListeners();
    this.nativeSnapshotListener?.remove();

    this.addedPlayerListeners = false;
  }

  private onProgress = (progress: PlaybackContextProgress) => {
    // Keep the confirmed timing while buffering or displaying an unconfirmed request.
    if (
      this._stalledTimer !== undefined ||
      (this.activePlayRequest !== undefined &&
        this.activePlayRequest.identifier !== this._queue.currentTrack?.identifier)
    ) {
      return;
    }
    // A native snapshot applies its progress, then republishes it here before
    // `_state` catches up with the snapshot's play state. It is not a new sample.
    if (
      this.progress?.elapsed === progress.elapsed &&
      this.progress.duration === progress.duration
    ) {
      return;
    }

    this.updateConfirmedProgress(progress, this._state);
  };

  /**
   * `playbackState` is the state the progress was sampled in. A native snapshot
   * carries its own, which can be newer than `this._state`.
   */
  private updateConfirmedProgress(
    progress: PlaybackContextProgress,
    playbackState: RelistenPlaybackState
  ) {
    if (this.progress && this.queue.currentTrack) {
      this.countPlay(this.progress, progress, playbackState);
    }

    this.progress = progress;
    this.progressIsPlaceholder = false;

    this.queue.savePlayerState();
  }

  /**
   * A play is a forward crossing of the threshold (4 minutes or half the
   * track) while listening: every crossing counts, including one after seeking
   * back below it, a Repeat One loop, or restarting the track. Sonos reports
   * its own plays, so its progress never counts here.
   *
   * A crossing while paused (scrubbing past the threshold) counts once
   * playback resumes on the same track, still past it. A jump from the
   * placeholder a track change sets never counts: that is a restore or a start
   * mid-track, and nothing was heard. Restoring a paused track at launch is
   * one, and its play was counted in the earlier session.
   */
  private countPlay(
    previous: PlaybackContextProgress,
    progress: PlaybackContextProgress,
    playbackState: RelistenPlaybackState
  ) {
    if (!this.playbackDriver.countsPlaysFromProgress) {
      return;
    }

    const wasEligible = isPastPlayThreshold(previous);
    const nowEligible = isPastPlayThreshold(progress);
    const listening = isPlaybackUnderway(playbackState);

    if (!nowEligible) {
      this.pausedCrossingPending = false;
      return;
    }
    if (!wasEligible && !this.progressIsPlaceholder) {
      if (listening) {
        this.reportPlay();
      } else {
        this.pausedCrossingPending = true;
      }
      return;
    }
    if (this.pausedCrossingPending && listening) {
      this.reportPlay();
    }
  }

  private reportPlay() {
    this.pausedCrossingPending = false;
    this.onShouldReportTrack.dispatch({
      playerQueueTrack: this.queue.currentTrack!,
      playbackStartedAt: this.queue.currentTrackPlaybackStartedAt || new Date(),
    });
  }

  private onQueueTrackChanged = (track?: PlayerQueueTrack) => {
    // The UI can announce a requested track before native playback selects it.
    if (!track || track.identifier !== this._queue.currentTrack?.identifier) {
      return;
    }

    if (track.identifier === this.activePlayRequest?.identifier) {
      // The queue confirmed the request, so the timing shown in the UI can now be saved.
      this.progress = sharedStateProgress.lastState();
    } else if (track.identifier !== this.confirmedTrackIdentifier) {
      // An automatic track change starts at zero. Duplicate notifications keep existing timing.
      const catalogDuration = track.playbackDuration;
      this.progress = {
        elapsed: 0,
        duration: catalogDuration != null && catalogDuration > 0 ? catalogDuration : 100,
        percent: 0,
      };
      sharedStateProgress.setState(this.progress);
    }
    if (track.identifier !== this.confirmedTrackIdentifier) {
      // Not a sample of the new track, so a jump from it is not a play (see countPlay).
      this.progressIsPlaceholder = true;
      this.pausedCrossingPending = false;
    }
    this.confirmedTrackIdentifier = track.identifier;
  };

  /** A saved queue always resumes on the phone, even if a room was playing it. */
  checkpointProgress(identifier: string) {
    return this.progressForOutput(identifier, PlaybackSource.Native);
  }

  private progressForOutput(identifier: string, destination: PlaybackSource) {
    if (identifier !== this.confirmedTrackIdentifier || !this.progress) return undefined;
    const track = this.queue.currentTrack;
    if (track?.identifier !== identifier) return undefined;
    const fromRoom = this.playbackDriver.source === PlaybackSource.Sonos;
    const toRoom = destination === PlaybackSource.Sonos;
    if (fromRoom === toRoom || !track.playlistContext || !isTrimmed(track.playlistContext)) {
      return this.progress;
    }

    const elapsed = toRoom
      ? track.fileTime(this.progress.elapsed)
      : track.playbackTime(this.progress.elapsed);
    const duration = (toRoom ? track.sourceTrack.duration : track.playbackDuration) ?? 0;
    return { elapsed, duration, percent: duration > 0 ? elapsed / duration : 0 };
  }

  private onNativeSnapshot = (snapshot: RelistenPlaybackSnapshot) => {
    if (isRemotePlayback()) {
      return;
    }

    const track = this._queue.orderedTracks.find(
      (entry) =>
        entry.identifier === snapshot.identifier &&
        entry.sourceTrack.uuid === snapshot.sourceTrackUuid
    );
    if (snapshot.identifier && !track) {
      return; // The queue was edited or replaced before this observation arrived.
    }
    if (!this.acceptNativeSession(snapshot)) {
      return;
    }

    if (track) {
      this.applyNativeTrackSnapshot(snapshot, track);
    } else {
      // An empty native player retains the selected queue entry for the next Play.
      this.nativeSequence = snapshot.sequence;
      this._queue.forgetPreparedNextTrack();
      this.publishPlayState(snapshot.playbackState);
      this._queue.flushPlayerState();
    }
  };

  /**
   * A replacement backend must match the pending target, including no selection when idle.
   * Applying the observation below advances the sequence; this check only adopts its session.
   */
  private acceptNativeSession(snapshot: RelistenPlaybackSnapshot): boolean {
    const validSequence = Number.isSafeInteger(snapshot.sequence) && snapshot.sequence >= 0;
    if (
      !snapshot.sessionId ||
      !validSequence ||
      this.retiredNativeSessions.has(snapshot.sessionId)
    ) {
      return false;
    }

    if (snapshot.sessionId !== this.nativeSessionId) {
      const startsRequestedTrack = snapshot.identifier === this.activePlayRequest?.identifier;
      if (this.nativeSessionId && !startsRequestedTrack) {
        return false;
      }
      if (this.nativeSessionId) {
        this.retiredNativeSessions.add(this.nativeSessionId);
      }
      this.nativeSessionId = snapshot.sessionId;
      this.nativeSequence = -1;
    }

    return snapshot.sequence > this.nativeSequence;
  }

  private applyNativeTrackSnapshot(snapshot: RelistenPlaybackSnapshot, track: PlayerQueueTrack) {
    const selectionChanged = track.identifier !== this._queue.currentTrack?.identifier;
    const request = this.activePlayRequest;
    const unexpectedTrack =
      selectionChanged && request !== undefined && track.identifier !== request.identifier;

    // Auto-advance during pause must not complete a Play that has not been issued yet.
    if (unexpectedTrack && request.phase === PlayRequestPhase.WaitingToIssue) {
      return;
    }
    if (unexpectedTrack) {
      this.activePlayRequest = undefined;
      this.requestedTrackIdentifier = undefined;
    }

    const saveImmediately =
      selectionChanged ||
      snapshot.checkpoint ||
      snapshot.playbackState === RelistenPlaybackState.Paused ||
      snapshot.playbackState === RelistenPlaybackState.Stopped;

    this._queue.applyPlaybackCheckpoint(() => {
      this.nativeSequence = snapshot.sequence;
      this.confirmNativeTrack(track);
      const progress = this.progressFromNativeSnapshot(snapshot, track, selectionChanged);
      this.applyNativePlayback(snapshot, progress, saveImmediately);
    }, saveImmediately);

    if (unexpectedTrack) {
      this.maybeStartNextPlayRequest();
    }
  }

  private confirmNativeTrack(track: PlayerQueueTrack) {
    // Restore selects an entry before native playback confirms it. Publication also
    // prepares the next stream and completes an issued Play request through listeners.
    if (currentTrackIdentifier.lastState() !== track.identifier) {
      currentTrackIdentifier.setState(track.identifier);
    }
    this.confirmedTrackIdentifier = track.identifier;
  }

  private progressFromNativeSnapshot(
    snapshot: RelistenPlaybackSnapshot,
    track: PlayerQueueTrack,
    selectionChanged: boolean
  ): PlaybackContextProgress {
    const previous = selectionChanged ? undefined : this.progress;
    let duration = previous?.duration ?? (track.playbackDuration || 100);
    let elapsed = previous?.elapsed ?? 0;

    if (
      snapshot.duration !== undefined &&
      Number.isFinite(snapshot.duration) &&
      snapshot.duration > 0
    ) {
      duration = snapshot.duration;
    }
    if (snapshot.elapsed !== undefined && Number.isFinite(snapshot.elapsed)) {
      elapsed = snapshot.elapsed;
    }
    elapsed = Math.max(0, elapsed);

    return { elapsed, duration, percent: duration > 0 ? elapsed / duration : 0 };
  }

  private applyNativePlayback(
    snapshot: RelistenPlaybackSnapshot,
    progress: PlaybackContextProgress,
    saveImmediately: boolean
  ) {
    const request = this.activePlayRequest;
    const previewingAnotherTrack =
      request !== undefined && request.identifier !== snapshot.identifier;
    const published = sharedStateProgress.lastState();
    const elapsedSecondChanged =
      !published || Math.floor(published.elapsed) !== Math.floor(progress.elapsed);
    const durationChanged = published?.duration !== progress.duration;
    const playbackStateChanged = snapshot.playbackState !== this._state;

    // Saves and listening history use every sample, even when a pending request owns the UI preview.
    this.updateConfirmedProgress(progress, snapshot.playbackState);
    if (previewingAnotherTrack) {
      return;
    }

    if (saveImmediately || elapsedSecondChanged || durationChanged || playbackStateChanged) {
      sharedStateProgress.setState(progress);
    }
    this.publishPlayState(snapshot.playbackState);
  }

  /**
   * Publishes the play state the native player or a remote player reports.
   * A report other than Stalled clears the stall timer, so buffering shown
   * for a pending command ends.
   */
  publishPlayState(playbackState: RelistenPlaybackState) {
    // Native completion ends buffering even when SharedState deduplicates the state value.
    if (playbackState !== RelistenPlaybackState.Stalled) {
      this.clearStalledTimer();
    }
    state.setState(playbackState);
  }

  private onNativePlayerStateChanged = (newState: RelistenPlaybackState) => {
    logger.debug('onNativePlayerStateChanged', newState);

    // Clear the default stalled UI fallback
    if (newState === RelistenPlaybackState.Playing) {
      this.clearStalledTimer();
    }

    if (!this.initialPlaybackStarted && newState == RelistenPlaybackState.Playing) {
      this.initialPlaybackStarted = true;
    }

    if (newState === RelistenPlaybackState.Paused || newState === RelistenPlaybackState.Stopped) {
      this.queue.flushPlayerState();
    }

    if (this._state != newState) {
      this._state = newState;
      this.onStateChanged.dispatch(newState);
    }
  };

  private onCurrentTrackIdentifierChanged = (newIdentifier?: string) => {
    if (
      !newIdentifier ||
      !this.activePlayRequest ||
      this.activePlayRequest.phase === PlayRequestPhase.WaitingToIssue ||
      newIdentifier !== this.activePlayRequest.identifier
    ) {
      return;
    }

    logger.debug('native track change completed active play request', {
      newIdentifier,
      activePlayRequestVersion: this.activePlayRequest.version,
      playRequestVersion: this.playRequestVersion,
    });

    // A snapshot publishes identity before its timing. Finish after that observation so a
    // queued seek cannot be overwritten by the confirming snapshot's earlier position.
    const request = this.currentlyProcessingPlayRequest;
    if (request) {
      void Promise.resolve().then(() => this.finishPlayRequest(request));
    }
  };

  private onRemoteControlEvent = (event: RelistenRemoteControlEvent) => {
    logger.debug('onRemoteControlEvent', event.method);

    if (event.method === 'seek' && event.positionSeconds !== undefined) {
      void this.seekToTime(event.positionSeconds);
    } else if (event.method === 'pause') {
      this.pause();
    } else if (event.method === 'resume' || event.method === 'play') {
      this.resume();
    } else if (event.method === 'prevTrack') {
      this.back();
    } else if (event.method === 'nextTrack') {
      this.next();
    }
  };

  private onTrackStreamingCacheComplete = (event: RelistenTrackStreamingCacheCompleteEvent) => {
    if (!this.enableStreamingCache) {
      return;
    }

    for (const track of this.queue.orderedTracks) {
      if (track.identifier === event.identifier) {
        DownloadManager.SHARED_INSTANCE.markCachedFileAsAvailableOffline(
          track.sourceTrack,
          event.totalBytes
        );

        // no need to refresh the next track to make it play from disk--it is already pre-buffered.
      }
    }
  };

  private onNativePlayerError = (error: RelistenErrorEvent) => {
    logger.warn('Native playback error', error);

    const request = this.currentlyProcessingPlayRequest;
    if (
      request &&
      this.activePlayRequest &&
      this.activePlayRequest.phase !== PlayRequestPhase.WaitingToIssue &&
      this.activePlayRequest.identifier === error.identifier
    ) {
      // Occurrence IDs survive Stop/Resume. An error alone cannot acknowledge
      // a new command for the same occurrence; wait for that command's result.
      this.activePlayRequest.failed = true;
      if (this.activePlayRequest.phase === PlayRequestPhase.AwaitingConfirmation) {
        this.finishPlayRequest(request);
      }
    }

    sharedStatsigClient().logEvent(
      trackPlaybackErrorEvent(this.queue.currentTrack?.sourceTrack, error.error)
    );

    showToast(
      [`Error: ${error.error.message}`, error.error.description].filter(Boolean).join('\n'),
      { tone: 'error' }
    );
  };
  // endregion
}

function isPastPlayThreshold(progress: PlaybackContextProgress) {
  return progress.elapsed >= 240 || progress.percent >= 0.5;
}

/** Playing, or stalled while playing; not paused or stopped. */
function isPlaybackUnderway(state: RelistenPlaybackState) {
  return state === RelistenPlaybackState.Playing || state === RelistenPlaybackState.Stalled;
}
