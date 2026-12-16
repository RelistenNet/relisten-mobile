import type { PlaylistRowGroup } from './playlist_hooks';
import { describe, expect, it } from 'vitest';
import '@/relisten/util/dayjs_setup';
import {
  clipPlaybackWindow,
  hasCrossfadeTransition,
  isTrimmed,
  parseTypedTime,
  previewWindow,
  playedSeconds,
  rangeLabel,
  rangeSeconds,
  snapRange,
  trimPatch,
} from './playlist_ranges';

describe('playlist ranges', () => {
  it('reads open ends as the file’s own', () => {
    expect(isTrimmed({})).toBe(false);
    expect(isTrimmed({ startMs: null, endMs: null })).toBe(false);
    expect(isTrimmed({ endMs: 90_000 })).toBe(true);
    expect(rangeSeconds({ startMs: 60_000 }, 600)).toEqual({ start: 60, end: 600 });
    expect(rangeSeconds({ startMs: 60_000 }, undefined)).toEqual({ start: 60, end: undefined });
  });

  it('plays the range’s length, stopping at the file’s end', () => {
    expect(playedSeconds({}, 600)).toBe(600);
    expect(playedSeconds({ startMs: 60_000, endMs: 180_000 }, 600)).toBe(120);
    // The server doesn't know durations, so a stored end may run past the file.
    expect(playedSeconds({ startMs: 500_000, endMs: 900_000 }, 600)).toBe(100);
    expect(playedSeconds({ startMs: 60_000 }, undefined)).toBe(0);
  });

  it('labels a trimmed entry in the file’s time', () => {
    expect(rangeLabel({}, 600)).toBeNull();
    expect(rangeLabel({ startMs: 862_000, endMs: 1_450_000 }, 1_800)).toBe('14:22 – 24:10');
    expect(rangeLabel({ startMs: 60_000 }, undefined)).toBe('1:00 – end');
  });

  it('rounds to ms and keeps the moving handle inside the track and five seconds from the other', () => {
    const range = { startMs: 10_000, endMs: 50_000 };
    expect(snapRange(range, 'start', 1_000.6, 100_000).startMs).toBe(1001);
    expect(snapRange(range, 'start', 48_000, 100_000)).toEqual({
      startMs: 45_000,
      endMs: 50_000,
    });
    expect(snapRange(range, 'end', 12_000, 100_000)).toEqual({
      startMs: 10_000,
      endMs: 15_000,
    });
    expect(snapRange(range, 'end', 120_000, 100_000).endMs).toBe(100_000);
  });

  it('leaves untouched ends alone and clears handles dragged to the file edges', () => {
    const range = { startMs: 10_000, endMs: 50_000 };
    expect(trimPatch(range, range, 100_000)).toEqual({});
    expect(trimPatch(range, { startMs: 0, endMs: 100_000 }, 100_000)).toEqual({
      startMs: null,
      endMs: null,
    });
    expect(trimPatch(range, { ...range, startMs: 20_000 }, 100_000)).toEqual({
      startMs: 20_000,
    });
  });

  it('parses typed times', () => {
    expect(parseTypedTime('14:22')).toBe(862);
    expect(parseTypedTime(' 1:02:03 ')).toBe(3723);
    expect(parseTypedTime('90')).toBe(90);
    expect(parseTypedTime('1:2')).toBe(62);
    expect(parseTypedTime('1:75')).toBeNull();
    expect(parseTypedTime('soon')).toBeNull();
    expect(parseTypedTime('')).toBeNull();
  });
});

it('plays from a seek or queue time inside the clip and restarts at the cut', () => {
  expect(clipPlaybackWindow(10_000, 50_000, 22_450)).toEqual({ start: 22_450, end: 50_000 });
  for (const cursor of [undefined, 9_000, 50_000, 55_000]) {
    expect(clipPlaybackWindow(10_000, 50_000, cursor)).toEqual({ start: 10_000, end: 50_000 });
  }
});

it('previews only kept audio up to the draft cut, including short clips and fractional times', () => {
  expect(previewWindow('end', 1170000, 1450250)).toEqual({ start: 1440250, end: 1450250 });
  // Moving the end by a second cues a shorter replay at the new cut.
  expect(previewWindow('replay', 1170000, 1451250)).toEqual({ start: 1447250, end: 1451250 });
  for (const side of ['start', 'end'] as const) {
    expect(previewWindow(side, 1170000, 1176500)).toEqual({ start: 1170000, end: 1176500 });
  }
});

it('offers crossfade for a cut between shows even without trims, and skips a continuous recording', () => {
  const group = (sourceUuid: string, trackPosition: number) =>
    ({
      entries: [
        {
          status: 'playable',
          entry: {},
          sourceTrack: { uuid: sourceUuid + trackPosition, sourceUuid, trackPosition },
        },
      ],
    }) as PlaylistRowGroup;
  const first = group('show-a', 1);
  const next = group('show-a', 2);
  expect(hasCrossfadeTransition([first])).toBe(false);
  expect(hasCrossfadeTransition([first, next])).toBe(false);
  expect(hasCrossfadeTransition([first, group('show-b', 2)])).toBe(true);
  next.entries[0].entry.startMs = 30000;
  expect(hasCrossfadeTransition([first, next])).toBe(true);
});
