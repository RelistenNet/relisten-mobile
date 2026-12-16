import { MIN_RANGE_MS } from '@/relisten/playlists/playlist_operations';
import { trackDuration } from '@/relisten/util/duration';

/**
 * Ranges: the part of its file a playlist entry plays (RelistenApi
 * `2026-12-05-playlist-ranges.md`). `startMs`/`endMs` are milliseconds into the
 * file; an absent end is the file's own start or end. Times shown to listeners
 * are times in the file (14:22 – 24:10), so they match timestamps and setlists.
 */

export interface EntryRange {
  startMs?: number | null;
  endMs?: number | null;
}

/** Whether an entry plays less than its whole file. */
export function isTrimmed(range: EntryRange): boolean {
  return range.startMs != null || range.endMs != null;
}

/**
 * The range in seconds into the file. An open end is the file's end, so it's
 * unknown until the track's duration is; an end past the file's end (the
 * server doesn't know durations) stops at it.
 */
export function rangeSeconds(
  range: EntryRange,
  durationSeconds: number | undefined
): { start: number; end: number | undefined } {
  const start = (range.startMs ?? 0) / 1000;
  const end = range.endMs != null ? range.endMs / 1000 : durationSeconds;
  return {
    start,
    end: end !== undefined && durationSeconds !== undefined ? Math.min(end, durationSeconds) : end,
  };
}

/** How long an entry plays, in seconds: its whole file when it has no range. */
export function playedSeconds(range: EntryRange, durationSeconds: number | undefined): number {
  const { start, end } = rangeSeconds(range, durationSeconds);
  return end === undefined ? 0 : Math.max(0, end - start);
}

/** "14:22 – 24:10", in the file's time. Null for an untrimmed entry. */
export function rangeLabel(range: EntryRange, durationSeconds: number | undefined): string | null {
  if (!isTrimmed(range)) {
    return null;
  }
  const { start, end } = rangeSeconds(range, durationSeconds);
  return `${trackDuration(start)} – ${end === undefined ? 'end' : trackDuration(end)}`;
}

/**
 * Snaps a trim to what's stored: whole milliseconds, at least MIN_RANGE_MS
 * long, inside the file, and an end at the file's edge stored as absent
 * (`null`), so dragging back to the edge clears it. `moving` is the end being
 * set; the other one gives way only if the range can't fit otherwise.
 */
export function snapRange(
  startMs: number,
  endMs: number,
  durationMs: number,
  moving: 'start' | 'end'
): { startMs: number | null; endMs: number | null } {
  const room = Math.max(0, durationMs - MIN_RANGE_MS);
  let start = clamp(Math.round(startMs), 0, room);
  let end = clamp(Math.round(endMs), MIN_RANGE_MS, durationMs);
  if (end - start < MIN_RANGE_MS) {
    if (moving === 'start') {
      start = end - MIN_RANGE_MS;
    } else {
      end = start + MIN_RANGE_MS;
    }
  }
  return {
    startMs: start <= 0 ? null : start,
    endMs: end >= durationMs ? null : end,
  };
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/**
 * Seconds from a typed time: `m:ss`, `h:mm:ss`, or plain seconds. Null when
 * it isn't one.
 */
export function parseTypedTime(text: string): number | null {
  const value = text.trim();
  if (/^\d+(\.\d+)?$/.test(value)) {
    return Number(value);
  }
  if (!/^\d+(:[0-5]?\d){1,2}(\.\d+)?$/.test(value)) {
    return null;
  }
  return value.split(':').reduce((total, part) => total * 60 + Number(part), 0);
}
