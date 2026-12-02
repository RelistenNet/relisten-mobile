import { describe, expect, it, vi } from 'vitest';

vi.mock('expo-crypto', () => ({
  getRandomValues: (bytes: Uint8Array) => bytes,
}));

import type { SonosPlayback } from './sonos_playback';
import { isRoomReadDue, type RoomReadMoment } from './sonos_room_reads';

const NOW = 1_000_000_000;

/** A room playing a 10-minute track, read `ago` ms before NOW at `positionMillis`. */
function playing(positionMillis: number, ago = 0): SonosPlayback {
  return {
    handle: 'h1',
    groupId: 'g1',
    groupName: 'Office',
    status: 'active',
    playbackState: 'PLAYBACK_STATE_PLAYING',
    positionMillis,
    observedAt: NOW - ago,
    queueVersion: 1,
    repeatMode: 'off',
    canRepeat: true,
    canRepeatOne: true,
    occurrence: { itemId: 'item', occurrenceId: 'o1', durationMillis: 600_000 },
  };
}

const moment = (changes: Partial<RoomReadMoment>): RoomReadMoment => ({
  appActive: false,
  followingInBackground: true,
  playback: playing(60_000),
  lastReadAt: NOW,
  now: NOW,
  ...changes,
});

describe('isRoomReadDue', () => {
  it('reads every 4 seconds in front', () => {
    expect(isRoomReadDue(moment({ appActive: true, now: NOW + 3999 }))).toBe(false);
    expect(isRoomReadDue(moment({ appActive: true, now: NOW + 4000 }))).toBe(true);
  });

  it('reads nothing in the background unless the app follows the room there', () => {
    expect(isRoomReadDue(moment({ followingInBackground: false, now: NOW + 60_000 }))).toBe(false);
  });

  it('reads every 15 seconds in the background', () => {
    expect(isRoomReadDue(moment({ now: NOW + 14_999 }))).toBe(false);
    expect(isRoomReadDue(moment({ now: NOW + 15_000 }))).toBe(true);
  });

  it('reads 2 seconds after the play threshold, ahead of the regular read', () => {
    // The threshold (4 minutes) comes 7 s after the last read, so the timed read is at 9 s.
    const nearThreshold = moment({ playback: playing(233_000) });
    expect(isRoomReadDue({ ...nearThreshold, now: NOW + 8999 })).toBe(false);
    expect(isRoomReadDue({ ...nearThreshold, now: NOW + 9000 })).toBe(true);
  });

  it('reads 2 seconds after the track should end', () => {
    const nearEnd = moment({ playback: playing(593_000) });
    expect(isRoomReadDue({ ...nearEnd, now: NOW + 9000 })).toBe(true);
  });

  it('skips a timed read within 5 seconds of the regular one', () => {
    // The timed read would land at 12 s, 3 s before the regular read at 15 s.
    const nearThreshold = moment({ playback: playing(230_000) });
    expect(isRoomReadDue({ ...nearThreshold, now: NOW + 12_000 })).toBe(false);
    expect(isRoomReadDue({ ...nearThreshold, now: NOW + 15_000 })).toBe(true);
  });

  it('reads a paused room only on the regular schedule', () => {
    const paused = { ...playing(233_000), playbackState: 'PLAYBACK_STATE_PAUSED' };
    expect(isRoomReadDue(moment({ playback: paused, now: NOW + 9000 }))).toBe(false);
  });
});
