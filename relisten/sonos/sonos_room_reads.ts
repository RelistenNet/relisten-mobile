import { isSonosPlaying, type SonosPlayback } from './sonos_playback';

/** How often the room is read while the app is in front. */
export const FOREGROUND_READ_MS = 4000;

/**
 * How often the room is read while the app runs in the background to keep
 * the lock screen on the room. Each read is a User Service request that
 * reads the Sonos cloud, so this is about 240 an hour rather than 900.
 */
export const BACKGROUND_READ_MS = 15_000;

/**
 * In the background, the room is also read this long after the track
 * should cross the play threshold and after it should end, so each track
 * gets a real reading at the moments its play and the next track's
 * lock-screen tile depend on.
 */
const TIMED_READ_DELAY_MS = 2000;

/** A timed read this close to another read is skipped; the other one serves. */
const TIMED_READ_MIN_GAP_MS = 5000;

/**
 * After this long without a successful read, the room's last reading is
 * shown as it was, without advancing the playhead, so a stale Playing can't
 * run on after the room stopped.
 */
export const STALE_READING_MS = 30_000;

/** Where a play counts: 4 minutes in, or halfway through a shorter track, as on the phone. */
export function playThresholdMillis(durationMillis: number | null | undefined): number {
  return durationMillis ? Math.min(240_000, durationMillis / 2) : 240_000;
}

export interface RoomReadMoment {
  /** Whether the app is in front. */
  appActive: boolean;
  /** Whether the app follows the room in the background (`SonosRemoteOutput.active`). */
  followingInBackground: boolean;
  playback: SonosPlayback | undefined;
  /** When the room was last read, on this phone's clock. */
  lastReadAt: number;
  now: number;
}

/** Whether the room should be read now. */
export function isRoomReadDue(moment: RoomReadMoment): boolean {
  if (moment.appActive) {
    return moment.now - moment.lastReadAt >= FOREGROUND_READ_MS;
  }
  if (!moment.followingInBackground) {
    return false;
  }
  return moment.now >= nextBackgroundReadAt(moment);
}

/**
 * The next background read: the regular one, or a timed read just after
 * the play threshold or the track's end if that comes first and isn't
 * within `TIMED_READ_MIN_GAP_MS` of another read.
 */
function nextBackgroundReadAt({ playback, lastReadAt, now }: RoomReadMoment): number {
  const regular = lastReadAt + BACKGROUND_READ_MS;
  if (!playback || !isSonosPlaying(playback) || playback.positionMillis === null) {
    return regular;
  }

  // Unclamped, unlike the shown playhead, so the end of the track lands at a fixed time.
  const observedAgo = playback.observedAt === null ? 0 : Math.max(0, now - playback.observedAt);
  const position = playback.positionMillis + observedAgo;
  const duration = playback.occurrence?.durationMillis ?? undefined;
  const marks = duration ? [playThresholdMillis(duration), duration] : [playThresholdMillis(null)];
  const timed = marks
    .map((mark) => now + (mark - position) + TIMED_READ_DELAY_MS)
    .filter(
      (at) => at > lastReadAt + TIMED_READ_MIN_GAP_MS && at < regular - TIMED_READ_MIN_GAP_MS
    );
  return Math.min(regular, ...timed);
}
