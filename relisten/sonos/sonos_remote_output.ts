import { nativePlayer, type RelistenRemoteOutputState } from '@/modules/relisten-audio-player';
import { sharedStatsigClient } from '@/relisten/events';
import type { PlayerQueueTrack } from '@/relisten/player/relisten_player_queue';
import { log } from '@/relisten/util/logging';
import { estimatedPositionMillis, isSonosPlaying, type SonosPlayback } from './sonos_playback';

const logger = log.extend('sonos-remote-output');

/**
 * Statsig gate for showing the room on the lock screen and keeping the app
 * running while it plays. It is a kill switch: the feature is on unless
 * Statsig knows the gate and it fails (`isSonosBackgroundSessionOn`).
 */
export const SONOS_BACKGROUND_SESSION_GATE = 'sonos_background_session';

/** The part of a Statsig gate evaluation the kill switch reads. */
export interface GateEvaluation {
  value: boolean;
  /** `Uninitialized`, `NoValues`, or `<source>:Recognized` / `<source>:Unrecognized`. */
  details: { reason: string };
}

/**
 * Whether the room goes on the lock screen. On by default: before Statsig
 * has values, without a network on the first launch, or when the gate
 * doesn't exist in Statsig. Only a gate Statsig recognizes, set to fail,
 * turns it off. A change reaches a running app at its next launch.
 */
export function isSonosBackgroundSessionOn(gate: GateEvaluation): boolean {
  return gate.value || !gate.details.reason.endsWith(':Recognized');
}

export interface SonosRemoteOutputNative {
  readonly supportsRemoteOutput: boolean;
  setRemoteOutput(state: RelistenRemoteOutputState | null): void;
}

/**
 * The room this phone controls, on the lock screen and in Control Center
 * (the Android notification) as the app's own. System commands go to
 * JavaScript (`setRemoteOutput`), and on iOS the native player keeps the app
 * running with silence while the room plays, so the app keeps reading it.
 *
 * The Statsig gate is read once per takeover and held until control ends,
 * so a gate change never flips the lock screen under a playing room. Each
 * room shown gets a new generation; the native module drops a command
 * pressed on a room no longer shown.
 */
export class SonosRemoteOutput {
  private showing = false;
  private generation = 0;
  /** The handle of the room the lock screen shows. */
  private shownRoom: string | undefined;
  /** The last state sent, so a stale room can be shown paused without a new reading. */
  private lastShown: RelistenRemoteOutputState | undefined;
  /** Where the room was at the reading `lastShown` came from, in seconds. */
  private positionAtReading = 0;

  constructor(
    private readonly native: SonosRemoteOutputNative = nativePlayer,
    private readonly gateOn: () => boolean = () =>
      isSonosBackgroundSessionOn(
        sharedStatsigClient().getFeatureGate(SONOS_BACKGROUND_SESSION_GATE)
      )
  ) {}

  /** Whether the room is on the lock screen, and the app follows it in the background. */
  get active(): boolean {
    return this.showing;
  }

  /** A room took over. Shows it from the next `show` if the binary and the gate allow. */
  begin() {
    this.showing = this.native.supportsRemoteOutput && this.gateOn();
    logger.debug(`room took over; lock screen ${this.showing ? 'shows it' : 'stays clear'}`);
  }

  /** Control of the room ended; the lock screen and the keep-alive go with it. */
  end() {
    if (!this.showing) {
      return;
    }
    this.showing = false;
    this.shownRoom = undefined;
    this.lastShown = undefined;
    this.native.setRemoteOutput(null);
  }

  /**
   * Sends the room's track and state to the lock screen. Called after every
   * reading and every command, changed or not: native code undoes a
   * command's optimistic play or pause unless a state follows it. A `stale`
   * reading shows paused at its position, so a Playing the room may have
   * stopped can't run on, nor keep the app awake.
   */
  show(playback: SonosPlayback, track: PlayerQueueTrack, stale: boolean, now = Date.now()) {
    if (!this.showing) {
      return;
    }
    if (playback.handle !== this.shownRoom) {
      this.shownRoom = playback.handle;
      this.generation += 1;
    }

    this.positionAtReading = (playback.positionMillis ?? 0) / 1000;
    const durationMillis =
      playback.occurrence?.durationMillis ?? (track.sourceTrack.duration ?? 0) * 1000;
    this.send({
      generation: this.generation,
      playing: isSonosPlaying(playback) && !stale,
      title: track.title,
      artist: track.artist,
      albumTitle: `Playing on ${playback.groupName}`,
      albumArt: track.albumArt,
      durationSeconds: durationMillis ? durationMillis / 1000 : undefined,
      elapsedSeconds: stale
        ? this.positionAtReading
        : estimatedPositionMillis(playback, now) / 1000,
      observedAtMs: now,
    });
  }

  /**
   * Shows a playing room paused at its last reading once readings go stale,
   * even when the store has no reading to publish (the room is being
   * checked) or a command holds it.
   */
  showStale(now = Date.now()) {
    if (!this.lastShown?.playing) {
      return;
    }
    this.send({
      ...this.lastShown,
      playing: false,
      elapsedSeconds: this.positionAtReading,
      observedAtMs: now,
    });
  }

  private send(state: RelistenRemoteOutputState) {
    this.lastShown = state;
    this.native.setRemoteOutput(state);
  }
}
