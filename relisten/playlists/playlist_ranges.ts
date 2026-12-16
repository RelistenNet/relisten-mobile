import type { PlaylistRowEntry, PlaylistRowGroup } from './playlist_hooks';
import type { SourceTrack } from '@/relisten/realm/models/source_track';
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
  const start = toFileTime(range, 0);
  const end = range.endMs != null ? range.endMs / 1000 : durationSeconds;
  return {
    start,
    end: end !== undefined && durationSeconds !== undefined ? Math.min(end, durationSeconds) : end,
  };
}

export function toFileTime(range: EntryRange, elapsed: number): number {
  return (range.startMs ?? 0) / 1000 + elapsed;
}

export function toClipTime(
  range: EntryRange,
  fileSeconds: number,
  durationSeconds?: number
): number {
  const { start, end } = rangeSeconds(range, durationSeconds);
  return Math.max(0, Math.min(fileSeconds, end ?? Infinity) - start);
}

/** An open end is unknown until the file's duration is available. */
export function clipDuration(range: EntryRange, durationSeconds?: number): number | undefined {
  const { start, end } = rangeSeconds(range, durationSeconds);
  return end === undefined ? undefined : Math.max(0, end - start);
}

/** Unknown durations contribute zero to playlist totals. */
export function playedSeconds(range: EntryRange, durationSeconds: number | undefined): number {
  return clipDuration(range, durationSeconds) ?? 0;
}

export function containsTimestamp(row: PlaylistRowEntry, seconds: number): boolean {
  if (!row.entry.trackId) return false;
  const { start, end } = rangeSeconds(row.entry, row.sourceTrack?.duration ?? undefined);
  return seconds >= Math.floor(start) && (end === undefined || seconds < Math.floor(end));
}

/** "14:22 – 24:10", in the file's time. Null for an untrimmed entry. */
export function rangeLabel(range: EntryRange, durationSeconds: number | undefined): string | null {
  if (!isTrimmed(range)) {
    return null;
  }
  const { start, end } = rangeSeconds(range, durationSeconds);
  return `${trackDuration(start)} – ${end === undefined ? 'end' : trackDuration(end)}`;
}

export interface TrimRange {
  startMs: number;
  endMs: number;
}

/** The editor always knows both boundaries. Only storage uses open ends. */
export function snapRange(
  range: TrimRange,
  moving: 'start' | 'end',
  ms: number,
  durationMs: number
): TrimRange {
  const min = Math.min(MIN_RANGE_MS, durationMs);
  if (moving === 'start') {
    const endMs = clamp(range.endMs, min, durationMs);
    return { startMs: clamp(Math.round(ms), 0, endMs - min), endMs };
  }
  const startMs = clamp(range.startMs, 0, durationMs - min);
  return { startMs, endMs: clamp(Math.round(ms), startMs + min, durationMs) };
}

/** Save only the ends the listener changed. An untouched end may have synced meanwhile. */
export function trimPatch(original: TrimRange, range: TrimRange, durationMs: number): EntryRange {
  const patch: EntryRange = {};
  if (range.startMs !== original.startMs) {
    patch.startMs = range.startMs === 0 ? null : range.startMs;
  }
  if (range.endMs !== original.endMs) patch.endMs = range.endMs === durationMs ? null : range.endMs;
  return patch;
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

/** A split in one track or consecutive files of a live recording has no audible cut. */
export function isContinuous(
  from: SourceTrack,
  endMs: number | null | undefined,
  to: SourceTrack,
  startMs: number | null | undefined
) {
  if (from.uuid === to.uuid) return endMs != null && endMs === startMs;
  return (
    (endMs == null || (from.duration != null && endMs >= from.duration * 1000)) &&
    (startMs ?? 0) === 0 &&
    from.sourceUuid === to.sourceUuid &&
    from.trackPosition + 1 === to.trackPosition
  );
}

export const PREVIEW_MS = 10_000;
export const REPLAY_MS = 4000;

/** Play from the cursor, restarting at the in point after the cut or a trim past it. */
export function clipPlaybackWindow(start: number, end: number, cursor?: number) {
  return { start: cursor != null && cursor >= start && cursor < end ? cursor : start, end };
}

/** A nudge replays just the new cut. Never preview audio outside the draft. */
export function previewWindow(side: 'start' | 'end' | 'replay', start: number, end: number) {
  if (side === 'replay') return { start: Math.max(start, end - REPLAY_MS), end };
  return side === 'start'
    ? { start, end: Math.min(end, start + PREVIEW_MS) }
    : { start: Math.max(start, end - PREVIEW_MS), end };
}

/** Offer the control when the playlist has a cut in its authored order. */
export function hasCrossfadeTransition(groups: PlaylistRowGroup[]) {
  let previous: PlaylistRowEntry | undefined;
  for (const group of groups) {
    for (const row of group.entries) {
      if (row.status !== 'playable' || !row.sourceTrack) continue;
      if (
        previous?.sourceTrack &&
        !isContinuous(
          previous.sourceTrack,
          previous.entry.endMs,
          row.sourceTrack,
          row.entry.startMs
        )
      ) {
        return true;
      }
      previous = row;
    }
  }
  return false;
}
