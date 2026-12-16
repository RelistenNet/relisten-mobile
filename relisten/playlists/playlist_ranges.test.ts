import { describe, expect, it } from 'vitest';
import '@/relisten/util/dayjs_setup';
import {
  isTrimmed,
  parseTypedTime,
  playedSeconds,
  rangeLabel,
  rangeSeconds,
  snapRange,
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

  it('snaps a trim to whole ms, stores the file’s edges as open, keeps 5 s', () => {
    expect(snapRange(1_000.6, 50_000, 100_000, 'start')).toEqual({ startMs: 1001, endMs: 50_000 });
    expect(snapRange(-50, 120_000, 100_000, 'end')).toEqual({ startMs: null, endMs: null });
    // The moving end gives way to the other.
    expect(snapRange(48_000, 50_000, 100_000, 'start')).toEqual({ startMs: 45_000, endMs: 50_000 });
    expect(snapRange(48_000, 50_000, 100_000, 'end')).toEqual({ startMs: 48_000, endMs: 53_000 });
    // Near the file's end the other one must give way too.
    expect(snapRange(99_000, 100_000, 100_000, 'start')).toEqual({ startMs: 95_000, endMs: null });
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
