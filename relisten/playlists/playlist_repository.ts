import type { TrackToAdd } from './track_groups';
import Realm from 'realm';
import {
  Playlist,
  PlaylistEntry,
  PlaylistSegment,
} from '@/relisten/realm/models/playlists/playlist';
import {
  applyChanges,
  applyPlaylistOperation,
  type EntryState,
  type NewEntry,
  orderedGroups,
  type PlaylistOperation,
  type PlaylistSnapshot,
  type SegmentState,
  type WorkingSnapshot,
} from '@/relisten/playlists/playlist_operations';
import {
  canEditPlaylist,
  deleteNeverCreated,
  deletePlaylistRows,
  discardUnsentPlaylist,
  ownedDeletion,
  issueCreateCommand,
  recordEdit,
  restoreDeletedOnDevice,
  visibleLibraryUserId,
  withdrawUnsentOperations,
} from '@/relisten/playlists/sync/playlist_sync_state';
import {
  crossfadeOf,
  DEFAULT_CROSSFADE_MS,
  MAX_CROSSFADE_MS,
  type MetadataEdit,
} from '@/relisten/playlists/sync/playlist_wire';
import { createUuidV7TypedId } from '@/relisten/util/typed_uuid_id';
import {
  entryStateOf,
  segmentStateOf,
  trackCount,
  writeEntryRow,
  writeSegmentRow,
} from '@/relisten/playlists/guide/guide_rows';
import {
  assertDescriptionLength,
  assertGuideLimits,
  GuideLimitError,
  normalizeGuideText,
  rewriteEntryLinks,
} from '@/relisten/playlists/guide/guide_text';
import { guideTextRefusal } from '@/relisten/playlists/guide/guide_markdown';

/** Local playlists follow the server contract's limits so they can be saved to an account later. */
export const PLAYLIST_LIMITS = {
  nameLength: 100,
  descriptionLength: 1000,
  entriesPerPlaylist: 5000,
} as const;

export const RECENTLY_DELETED_DAYS = 30;

export const newPlaylistId = () => createUuidV7TypedId('playlist');
export const newSegmentId = () => createUuidV7TypedId('playlist_segment');
export const newEntryId = () => createUuidV7TypedId('playlist_entry');

export class PlaylistLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PlaylistLimitError';
  }
}

/**
 * Cleans text the way the server validates it, so a save never fails there:
 * no NUL characters or broken surrogate pairs, NFC, trimmed, and limited by
 * Unicode characters rather than UTF-16 units, so an emoji is never cut in half.
 */
function normalizePlaylistText(text: string, maxCharacters: number): string {
  const clean = text
    .replace(/\0/g, '')
    .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '\uFFFD')
    .normalize('NFC')
    .trim();
  return Array.from(clean).slice(0, maxCharacters).join('').trim();
}

export function normalizePlaylistName(name: string): string {
  return normalizePlaylistText(name, PLAYLIST_LIMITS.nameLength);
}

export function normalizePlaylistDescription(description: string | undefined): string | undefined {
  const value =
    description === undefined
      ? undefined
      : normalizePlaylistText(description, PLAYLIST_LIMITS.descriptionLength);
  return value ? value : undefined;
}

export function readPlaylistSnapshot(realm: Realm, playlistId: string): WorkingSnapshot {
  const segments = new Map<string, SegmentState>();
  for (const s of realm
    .objects(PlaylistSegment)
    .filtered('playlistId == $0 AND live == true', playlistId)) {
    segments.set(s.segmentId, segmentStateOf(s));
  }

  const entries = new Map<string, EntryState>();
  for (const e of realm
    .objects(PlaylistEntry)
    .filtered('playlistId == $0 AND live == true', playlistId)) {
    entries.set(e.entryId, entryStateOf(e));
  }

  return { segments, entries };
}

/**
 * Creates a playlist with these groups. While an account is the visible owner
 * the playlist belongs to it from the start, with a create command holding its
 * initial structure.
 */
export function createPlaylist(realm: Realm, name: string, groups: TrackToAdd[][] = []): Playlist {
  return insertPlaylist(realm, { name }, groups.map(appendSegment));
}

/**
 * Makes a new playlist from one of the listener's own, named "<name> copy":
 * its description, every group in order with its intro, and every track and
 * text block with its note. It is a new playlist with fresh IDs, created like
 * any other, so an account copy syncs as its own create. Timestamp links in
 * its text point at the copy's entries.
 */
export function duplicatePlaylist(realm: Realm, playlistId: string): Playlist {
  const original = accessiblePlaylist(realm, playlistId);
  if (!original) {
    throw new Error('Playlist not found.');
  }

  const groups = orderedGroups(readPlaylistSnapshot(realm, playlistId)).map((group) => ({
    description: group.segment.description,
    entries: group.entries,
  }));
  return insertPlaylist(
    realm,
    // Realm reads an unset description as null.
    {
      name: copyName(original.name),
      description: original.description ?? undefined,
      crossfadeMs: original.crossfadeMs ?? undefined,
    },
    groupCopies(groups)
  );
}

/**
 * Inserts operations that re-create these groups at the end of a playlist,
 * with fresh IDs: the server never accepts an ID it has seen. Timestamp links
 * between the copied entries follow their new IDs. A group with neither
 * entries nor an intro is dropped, since a segment can't be empty.
 */
export function groupCopies(groups: GroupToCopy[]): PlaylistOperation[] {
  const newIds = new Map(
    groups.flatMap((group) => group.entries.map((entry) => [entry.entryId, newEntryId()]))
  );
  const relink = (text: string | undefined) => (text ? rewriteEntryLinks(text, newIds) : undefined);

  return groups
    .filter((group) => group.entries.length > 0 || group.description)
    .map((group) => ({
      type: 'insert_segment',
      segmentId: newSegmentId(),
      description: relink(group.description),
      entries: group.entries.map((entry) => {
        const copy: NewEntry = { entryId: newIds.get(entry.entryId)! };
        if (entry.trackId) {
          copy.trackId = entry.trackId;
        }
        if (entry.description) {
          copy.description = relink(entry.description);
        }
        if (entry.startMs !== undefined) {
          copy.startMs = entry.startMs;
        }
        if (entry.endMs !== undefined) {
          copy.endMs = entry.endMs;
        }
        return copy;
      }),
    }));
}

/** A group's intro and entries, as `groupCopies` re-creates them. */
export interface GroupToCopy {
  description?: string;
  entries: NewEntry[];
}

const COPY_SUFFIX = ' copy';

/** "<name> copy", shortening the name rather than the suffix to fit the limit. */
function copyName(name: string): string {
  const room = PLAYLIST_LIMITS.nameLength - COPY_SUFFIX.length;
  return Array.from(name).slice(0, room).join('').trim() + COPY_SUFFIX;
}

/**
 * Writes a new playlist and applies its first operations. The rows are
 * written before an account owner is set, so they go into the create
 * command rather than the outbox as separate edits.
 */
function insertPlaylist(
  realm: Realm,
  details: { name: string; description?: string; crossfadeMs?: number },
  operations: PlaylistOperation[]
): Playlist {
  const now = new Date();
  const name = normalizePlaylistName(details.name) || 'New Playlist';

  return realm.write(() => {
    const playlist = realm.create(Playlist, {
      playlistId: newPlaylistId(),
      name,
      description: normalizePlaylistDescription(details.description),
      crossfadeMs: details.crossfadeMs,
      entryCount: 0,
      createdAt: now,
      updatedAt: now,
    });
    applyInWrite(realm, playlist, operations);
    const owner = visibleLibraryUserId(realm);
    if (owner) {
      playlist.ownerUserId = owner;
      playlist.libraryUserId = owner;
      issueCreateCommand(realm, playlist);
    }
    return playlist;
  });
}

/** Appends one segment holding these tracks, in order, at the end of the playlist. */
export function appendSegment(tracks: TrackToAdd[]): PlaylistOperation {
  return {
    type: 'insert_segment',
    segmentId: newSegmentId(),
    entries: tracks.map((track) => ({
      entryId: newEntryId(),
      ...(typeof track === 'string' ? { trackId: track } : track),
    })),
  };
}

// region Guide content

/**
 * Builders for guide edits. Each normalizes the text the way the server stores
 * it and refuses one that is too long, so the operation replays exactly. The
 * per-playlist limits are checked when the operation is applied.
 */

/** Sets or clears a group's description. Clearing a group with no entries removes it. */
export function segmentDescriptionEdit(
  segmentId: string,
  description: string | null
): PlaylistOperation {
  return { type: 'update_segment', segmentId, description: guideText(description) ?? null };
}

/** Sets or clears a track's note, or changes a text block's text (which can't be cleared). */
export function entryDescriptionEdit(
  entryId: string,
  description: string | null
): PlaylistOperation {
  return { type: 'update_entry', entryId, description: guideText(description) ?? null };
}

/**
 * Sets the part of its file a track entry plays, in ms. `null` clears an end
 * (back to the file's start or end); an absent one is left as it is.
 */
export function entryRangeEdit(
  entryId: string,
  range: { startMs?: number | null; endMs?: number | null }
): PlaylistOperation {
  const whole = (ms: number | null | undefined) => (ms == null ? ms : Math.round(ms));
  return {
    type: 'update_entry',
    entryId,
    ...(range.startMs !== undefined && { startMs: whole(range.startMs) }),
    ...(range.endMs !== undefined && { endMs: whole(range.endMs) }),
  };
}

/** Inserts a text block into a group, after or before an entry. */
export function insertTextBlock(
  segmentId: string,
  text: string,
  anchors: { afterEntryId?: string; beforeEntryId?: string }
): PlaylistOperation {
  return {
    type: 'insert_entries',
    segmentId,
    ...anchors,
    entries: [{ entryId: newEntryId(), description: requiredGuideText(text) }],
  };
}

/** Inserts a group with only a description, between groups. */
export function insertProseSegment(
  text: string,
  anchors: { afterSegmentId?: string; beforeSegmentId?: string }
): PlaylistOperation {
  return {
    type: 'insert_segment',
    segmentId: newSegmentId(),
    ...anchors,
    description: requiredGuideText(text),
    entries: [],
  };
}

function guideText(text: string | null): string | undefined {
  const normalized = normalizeGuideText(text);
  assertDescriptionLength(normalized);
  const refusal = normalized ? guideTextRefusal(normalized) : null;
  if (refusal) {
    throw new GuideLimitError(refusal);
  }
  return normalized;
}

function requiredGuideText(text: string): string {
  const normalized = guideText(text);
  if (!normalized) {
    throw new PlaylistLimitError('Write something first.');
  }
  return normalized;
}

// endregion

export interface AppliedEdit {
  changed: boolean;
  /** Outbox operations recorded for an account playlist; empty for device playlists. */
  operationIds: string[];
}

/**
 * Applies operations in order, in one transaction: either all of them land or,
 * if they would leave the playlist over a limit, none do. In an account playlist each operation
 * that changed something is also appended to the owner's outbox.
 */
export function applyOperations(
  realm: Realm,
  playlistId: string,
  operations: PlaylistOperation[]
): AppliedEdit {
  return realm.write(() => {
    const playlist = accessiblePlaylist(realm, playlistId);
    if (!playlist) {
      throw new Error('Playlist not found.');
    }
    return applyInWrite(realm, playlist, operations);
  });
}

/** Undoes an account playlist edit that has not been sent. Returns false once it has. */
export function withdrawEdit(realm: Realm, playlistId: string, operationIds: string[]): boolean {
  return realm.write(() => withdrawUnsentOperations(realm, playlistId, operationIds));
}

/**
 * Reads the playlist once and applies each operation to that working copy,
 * writing only the rows each one changed.
 */
function applyInWrite(
  realm: Realm,
  playlist: Playlist,
  operations: PlaylistOperation[]
): AppliedEdit {
  const snapshot = readPlaylistSnapshot(realm, playlist.playlistId);
  const operationIds: string[] = [];
  let changed = false;
  let checkGuideLimits = false;

  for (const operation of operations) {
    const { status, changes } = applyPlaylistOperation(snapshot, operation);
    if (status !== 'applied') {
      continue;
    }
    const sizeBefore = snapshot.entries.size;
    applyChanges(snapshot, changes);
    // Only growth is refused: a playlist pushed over the limit (pending additions
    // plus another device's) can always shrink. Text blocks count, as on the server.
    if (
      snapshot.entries.size > PLAYLIST_LIMITS.entriesPerPlaylist &&
      snapshot.entries.size > sizeBefore
    ) {
      throw new PlaylistLimitError(
        `A playlist can hold up to ${PLAYLIST_LIMITS.entriesPerPlaylist.toLocaleString()} tracks and notes.`
      );
    }
    checkGuideLimits ||= mayExceedGuideLimits(operation);
    changed = true;
    const operationId = recordEdit(realm, playlist, operation, changes);
    if (operationId) {
      operationIds.push(operationId);
    }
  }

  // The server checks the guide limits against the state a batch leaves
  // behind, so they are checked once here, after the last operation. A refusal
  // throws out of the caller's write, which discards the rows written above.
  if (checkGuideLimits) {
    assertGuideLimits(snapshot, playlist.description);
  }

  if (changed) {
    playlist.entryCount = trackCount(snapshot);
    playlist.updatedAt = new Date();
  }
  return { changed, operationIds };
}

/**
 * Operations that can push a playlist over the guide limits, so a batch with
 * one has its final state checked: those that add guide text, and those that can take the
 * last entry out of a described group, leaving it text-only.
 */
function mayExceedGuideLimits(operation: PlaylistOperation): boolean {
  switch (operation.type) {
    case 'move_entry':
    case 'delete_entry':
      return true;
    case 'insert_segment':
      return !!operation.description || operation.entries.some((entry) => entry.description);
    case 'insert_entries':
      return operation.entries.some((entry) => entry.description);
    case 'update_segment':
    case 'update_entry':
      return !!operation.description;
    default:
      return false;
  }
}

/**
 * Replaces a playlist's structure with an earlier snapshot. Used by Undo on
 * device playlists, where IDs can be reused because nothing else holds them.
 * Account playlists withdraw unsent operations instead (`withdrawEdit`),
 * because the server never lets a deleted ID come back.
 */
export function restoreSnapshot(
  realm: Realm,
  playlistId: string,
  snapshot: PlaylistSnapshot
): boolean {
  return realm.write(() => {
    const playlist = accessiblePlaylist(realm, playlistId);
    // A playlist saved to an account since the snapshot can't go back to it.
    if (!playlist || playlist.libraryUserId) {
      return false;
    }
    const current = readPlaylistSnapshot(realm, playlistId);

    deleteByIds(
      realm,
      PlaylistEntry,
      [...current.entries.keys()].filter((id) => !snapshot.entries.has(id))
    );
    deleteByIds(
      realm,
      PlaylistSegment,
      [...current.segments.keys()].filter((id) => !snapshot.segments.has(id))
    );
    for (const segment of snapshot.segments.values()) {
      writeSegmentRow(realm, playlistId, segment);
    }
    for (const entry of snapshot.entries.values()) {
      writeEntryRow(realm, playlistId, entry);
    }

    playlist.entryCount = trackCount(snapshot);
    playlist.updatedAt = new Date();
    return true;
  });
}

export function updatePlaylistDetails(
  realm: Realm,
  playlistId: string,
  details: { name?: string; description?: string | null; crossfadeMs?: number }
) {
  realm.write(() => {
    const playlist = accessiblePlaylist(realm, playlistId);
    if (!playlist) {
      return;
    }
    const edit: MetadataEdit = { type: 'update_metadata' };
    if (details.name !== undefined) {
      const name = normalizePlaylistName(details.name);
      if (name && name !== playlist.name) {
        playlist.name = name;
        edit.name = name;
      }
    }
    if (details.description !== undefined) {
      const description = normalizePlaylistDescription(details.description ?? undefined);
      if ((description ?? null) !== (playlist.description ?? null)) {
        // The playlist's description counts toward the same total as guide text.
        assertGuideLimits(readPlaylistSnapshot(realm, playlistId), description);
        playlist.description = description;
        edit.description = description ?? null;
      }
    }
    if (
      details.crossfadeMs !== undefined &&
      details.crossfadeMs !== (playlist.crossfadeMs ?? DEFAULT_CROSSFADE_MS)
    ) {
      if (
        !Number.isInteger(details.crossfadeMs) ||
        details.crossfadeMs < 0 ||
        details.crossfadeMs > MAX_CROSSFADE_MS
      )
        throw new RangeError('Invalid crossfade');
      playlist.crossfadeMs = crossfadeOf(details.crossfadeMs);
      edit.crossfadeMs = details.crossfadeMs;
    }
    if (
      edit.name === undefined &&
      edit.description === undefined &&
      edit.crossfadeMs === undefined
    ) {
      return;
    }
    playlist.updatedAt = new Date();
    recordEdit(realm, playlist, edit);
  });
}

/**
 * Removes a playlist and its rows outright, to undo creating one. An account
 * playlist can only be removed while its create command is still unsent;
 * returns false once the account may already have it.
 */
export function deletePlaylistPermanently(realm: Realm, playlistId: string): boolean {
  return realm.write(() => {
    const playlist = accessiblePlaylist(realm, playlistId);
    if (!playlist) {
      return true;
    }
    if (playlist.libraryUserId && !discardUnsentPlaylist(realm, playlist)) {
      return false;
    }
    deletePlaylistRows(realm, [playlistId]);
    realm.delete(playlist);
    return true;
  });
}

/** Moves a device playlist (or a never-created account one) to Recently Deleted. */
export function deletePlaylistOnDevice(realm: Realm, playlistId: string) {
  realm.write(() => {
    const playlist = accessiblePlaylist(realm, playlistId);
    if (!playlist) {
      return;
    }
    if (playlist.libraryUserId) {
      // Only a playlist the server has never seen may vanish from the device alone.
      if (ownedDeletion(realm, playlist) === 'local') {
        deleteNeverCreated(realm, playlist);
      }
    } else {
      playlist.deletedAt = new Date();
    }
  });
}

/** Brings a playlist back from the device's Recently Deleted; see restoreDeletedOnDevice. */
export function restorePlaylistOnDevice(
  realm: Realm,
  playlistId: string,
  signedInUserId: string | undefined
) {
  realm.write(() => {
    const playlist = accessiblePlaylist(realm, playlistId);
    if (playlist) {
      restoreDeletedOnDevice(realm, playlist, signedInUserId);
    }
  });
}

/** Permanently removes playlists deleted more than RECENTLY_DELETED_DAYS ago. Runs at startup. */
export function purgeExpiredPlaylists(realm: Realm, now = new Date()) {
  const cutoff = new Date(now.getTime() - RECENTLY_DELETED_DAYS * 24 * 60 * 60 * 1000);
  const expired = realm.objects(Playlist).filtered('deletedAt != null AND deletedAt < $0', cutoff);
  if (expired.length === 0) {
    return;
  }

  realm.write(() => {
    deletePlaylistRows(
      realm,
      expired.map((playlist) => playlist.playlistId)
    );
    realm.delete(expired);
  });
}

function deleteByIds(
  realm: Realm,
  type: typeof PlaylistEntry | typeof PlaylistSegment,
  ids: string[]
) {
  for (const id of ids) {
    const row = realm.objectForPrimaryKey<PlaylistEntry | PlaylistSegment>(type, id);
    if (row) {
      realm.delete(row);
    }
  }
}

/**
 * The playlist if the current listener may edit it. Another account's
 * playlist, or one they only follow, reads as missing.
 */
function accessiblePlaylist(realm: Realm, playlistId: string): Playlist | null {
  const playlist = realm.objectForPrimaryKey(Playlist, playlistId);
  return playlist && canEditPlaylist(realm, playlist) ? playlist : null;
}
