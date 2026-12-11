import { generateNKeysBetween } from 'fractional-indexing';
import { describe, expect, it } from 'vitest';
import { normalizeGuideText } from './guide/guide_text';
import shared from './playlist_op_vectors.json';
import {
  applyChanges,
  applyPlaylistOperation,
  type EntryDestination,
  type EntryState,
  type NewEntry,
  orderedGroups,
  type PlaylistOperation,
  type SegmentState,
  type WorkingSnapshot,
} from './playlist_operations';

// Vectors shared with the User Service and relisten-web (RelistenApi:
// RelistenUserServiceTests/Fixtures/playlists/playlist-op-vectors.json). Copy
// the file over when it changes there.

interface WireEntry {
  id: string;
  track_id?: string | null;
  description?: string;
  start_ms?: number;
  end_ms?: number;
}

interface WirePlaylist {
  name: string;
  description?: string;
  crossfade_ms?: number;
  segments: { id: string; description?: string; entries: WireEntry[] }[];
}

interface WireOp {
  operation_type: string;
  payload: Record<string, unknown>;
}

/** Either each operation's status, or the code the whole batch is refused with. */
interface Vector {
  name: string;
  before: WirePlaylist;
  operations: WireOp[];
  statuses?: string[];
  error?: string;
  after: WirePlaylist;
}

const vectors = shared.vectors as Vector[];

/**
 * Metadata edits don't go through the operation engine on the device: the
 * repository normalizes them (`updatePlaylistDetails`) and sync replays them
 * (`applyMetadata`). The engine doesn't track deleted IDs either; the server
 * alone answers `id_conflict`.
 */
const engineVectors = vectors.filter(
  (vector) =>
    vector.operations.every((op) => op.operation_type !== 'update_metadata') &&
    !vector.statuses?.includes('id_conflict')
);

function toSnapshot(playlist: WirePlaylist): WorkingSnapshot {
  const segments = new Map<string, SegmentState>();
  const entries = new Map<string, EntryState>();
  const segmentRanks = generateNKeysBetween(null, null, playlist.segments.length);
  playlist.segments.forEach((segment, si) => {
    segments.set(segment.id, {
      segmentId: segment.id,
      rank: segmentRanks[si],
      ...(segment.description && { description: segment.description }),
    });
    const ranks = generateNKeysBetween(null, null, segment.entries.length);
    segment.entries.forEach((entry, ei) => {
      entries.set(entry.id, {
        entryId: entry.id,
        segmentId: segment.id,
        rank: ranks[ei],
        ...entryFields(entry),
      });
    });
  });
  return { segments, entries };
}

function entryFields(entry: WireEntry): Omit<NewEntry, 'entryId'> {
  return {
    ...(entry.track_id && { trackId: entry.track_id }),
    ...(entry.description && { description: entry.description }),
    ...(entry.start_ms !== undefined && { startMs: entry.start_ms }),
    ...(entry.end_ms !== undefined && { endMs: entry.end_ms }),
  };
}

function toWire(snapshot: WorkingSnapshot) {
  return orderedGroups(snapshot).map(({ segment, entries }) => ({
    id: segment.segmentId,
    ...(segment.description && { description: segment.description }),
    entries: entries.map((entry) => ({
      id: entry.entryId,
      ...(entry.trackId && { track_id: entry.trackId }),
      ...(entry.description && { description: entry.description }),
      ...(entry.startMs !== undefined && { start_ms: entry.startMs }),
      ...(entry.endMs !== undefined && { end_ms: entry.endMs }),
    })),
  }));
}

/** The wire payload as the device's builders would have made it, text normalized. */
function toOperation({ operation_type: type, payload: p }: WireOp): PlaylistOperation {
  const text = (value: unknown) =>
    value === undefined ? undefined : (normalizeGuideText(value as string | null) ?? null);
  const newEntries = (entries: unknown) =>
    (entries as (WireEntry & { entry_id: string })[]).map((entry) => ({
      entryId: entry.entry_id,
      ...entryFields({ ...entry, description: normalizeGuideText(entry.description) }),
    }));
  const id = (key: string) => p[key] as string;
  const optionalId = (key: string) => p[key] as string | undefined;
  switch (type) {
    case 'insert_segment':
      return {
        type,
        segmentId: id('segment_id'),
        afterSegmentId: optionalId('after_segment_id'),
        beforeSegmentId: optionalId('before_segment_id'),
        description: text(p.description) ?? undefined,
        entries: newEntries(p.entries ?? []),
      };
    case 'update_segment':
      return { type, segmentId: id('segment_id'), description: text(p.description) ?? null };
    case 'move_segment':
      return {
        type,
        segmentId: id('segment_id'),
        afterSegmentId: optionalId('after_segment_id'),
        beforeSegmentId: optionalId('before_segment_id'),
      };
    case 'delete_segment':
      return { type, segmentId: id('segment_id') };
    case 'insert_entries':
      return {
        type,
        segmentId: id('segment_id'),
        afterEntryId: optionalId('after_entry_id'),
        beforeEntryId: optionalId('before_entry_id'),
        entries: newEntries(p.entries),
      };
    case 'update_entry':
      return {
        type,
        entryId: id('entry_id'),
        description: text(p.description),
        startMs: p.start_ms as number | null | undefined,
        endMs: p.end_ms as number | null | undefined,
      };
    case 'move_entry': {
      const d = p.destination as Record<string, string | undefined>;
      const destination: EntryDestination = d.new_segment_id
        ? {
            newSegmentId: d.new_segment_id,
            afterSegmentId: d.after_segment_id,
            beforeSegmentId: d.before_segment_id,
          }
        : {
            segmentId: d.segment_id!,
            afterEntryId: d.after_entry_id,
            beforeEntryId: d.before_entry_id,
          };
      return { type, entryId: id('entry_id'), destination };
    }
    case 'delete_entry':
      return { type, entryId: id('entry_id') };
  }
  throw new Error(`Unknown operation ${type}`);
}

/** The engine reports a skip the server gives as `target_deleted` as `target_missing`. */
const deviceStatus = (status: string) => (status === 'target_deleted' ? 'target_missing' : status);

describe('shared playlist operation vectors', () => {
  it('runs every vector the engine covers', () => {
    expect(engineVectors.length).toBeGreaterThan(20);
  });

  it.each(engineVectors.map((v) => [v.name, v] as const))('%s', (_, vector) => {
    const snapshot = toSnapshot(vector.before);
    const run = () =>
      vector.operations.map((op) => {
        const { status, changes } = applyPlaylistOperation(snapshot, toOperation(op));
        applyChanges(snapshot, changes);
        return status;
      });

    if (vector.error) {
      expect(run).toThrow();
      return;
    }
    expect(run()).toEqual(vector.statuses!.map(deviceStatus));
    // A text entry's track is written either absent or null.
    const after = vector.after.segments.map((segment) => ({
      ...segment,
      entries: segment.entries.map(({ track_id, ...entry }) => ({
        ...entry,
        ...(track_id && { track_id }),
      })),
    }));
    expect(toWire(snapshot)).toEqual(after);
  });
});
