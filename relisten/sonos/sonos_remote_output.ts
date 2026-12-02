import { nativePlayer, type RelistenRemoteOutputState } from '@/modules/relisten-audio-player';
import { sharedStatsigClient } from '@/relisten/events';
import { log } from '@/relisten/util/logging';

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

/** The room's track as the lock screen shows it. */
export type SonosRemoteOutputShown = Omit<RelistenRemoteOutputState, 'generation'>;

export interface SonosRemoteOutputNative {
  readonly supportsRemoteOutput: boolean;
  setRemoteOutput(state: RelistenRemoteOutputState | null): void;
}

/**
 * The room this phone controls, shown on the lock screen and in Control
 * Center (the Android notification) as the app's own. While it shows, the
 * native player sends every system command to JavaScript, and on iOS keeps
 * the app running with silence while the room plays (`setRemoteOutput`).
 *
 * The Statsig gate is read once per takeover and held until control ends,
 * so a gate change never flips the lock screen under a playing room.
 *
 * Each takeover gets a new generation. Native commands carry the generation
 * the lock screen showed when the listener pressed them; one from an earlier
 * takeover is dropped (`accepts`).
 */
export class SonosRemoteOutput {
  private generation = 0;
  private showing = false;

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
    this.generation += 1;
    this.showing = this.native.supportsRemoteOutput && this.gateOn();
    logger.debug(`room took over; lock screen ${this.showing ? 'shows it' : 'stays clear'}`);
  }

  /**
   * Sends the room's state to the lock screen. Called after every read and
   * every command, changed or not: native code undoes a command's
   * optimistic play or pause unless a state follows it.
   */
  show(shown: SonosRemoteOutputShown) {
    if (!this.showing) {
      return;
    }
    this.native.setRemoteOutput({ ...shown, generation: this.generation });
  }

  /** Control of the room ended; the lock screen and the keep-alive go with it. */
  end() {
    if (!this.showing) {
      return;
    }
    this.showing = false;
    this.native.setRemoteOutput(null);
  }

  /** Whether a system command was meant for the room shown now. */
  accepts(generation: number): boolean {
    return this.showing && generation === this.generation;
  }
}
