/// <reference types="node" />
import { PlaylistSyncService } from './playlist_sync_service';
import { storeConfirmedFollow } from '../sharing/followed_playlists';
import {
  AccountsApiError,
  type AuthorizedAccountsApiClient,
} from '@/relisten/accounts/api/accounts_api_client';
import {
  duplicatePlaylist,
  readPlaylistSnapshot,
  updatePlaylistDetails,
} from '../playlist_repository';
import { orderedGroups } from '../playlist_operations';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Realm from 'realm';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FAVORITE_REALM_MODELS } from '@/relisten/realm/models/library';
import {
  Playlist,
  PlaylistCommand,
  PlaylistEntry,
  PlaylistOperation,
  PLAYLIST_REALM_MODELS,
} from '@/relisten/realm/models/playlists/playlist';
import {
  setEntryRange,
  splitEntry,
  joinEntries,
  undoForLatestEdit,
  setEntryDescription,
} from '@/relisten/playlists/playlist_actions';
import { createUuidV7TypedId, parseUuidTypedId } from '@/relisten/util/typed_uuid_id';
import {
  appendOperation,
  applyChangesPage,
  applySnapshot,
  claimDevicePlaylists,
  issueCreateCommand,
  rebuildDisplayed,
} from './playlist_sync_state';
import {
  type CreatePlaylistRequest,
  type PlaylistSnapshotResponse,
  type WireOperation,
  toWireOperation,
} from './playlist_wire';

vi.mock('@/relisten/util/logging', () => ({ log: { extend: () => console } }));

vi.mock('expo-crypto', () => ({
  getRandomValues: (bytes: Uint8Array<ArrayBuffer>) => globalThis.crypto.getRandomValues(bytes),
}));

const owner = 'user_01890a5dac96774bbcceb302099a8051';
const playlistId = 'playlist_01890a5dac96774bbcceb302099a8052';
const segmentId = 'playlist_segment_01890a5dac96774bbcceb302099a8053';
const clipId = 'playlist_entry_01890a5dac96774bbcceb302099a8054';
const wholeId = 'playlist_entry_01890a5dac96774bbcceb302099a8055';
const trackId = 'track_01k8000000e008000000000006';

/** The one catalog field guide rows read, standing in for the full catalog models. */
const SourceTrackDuration: Realm.ObjectSchema = {
  name: 'SourceTrack',
  primaryKey: 'uuid',
  properties: { uuid: 'string', duration: 'double?' },
};

const snapshot: PlaylistSnapshotResponse = {
  contract_version: 1,
  playlist_id: playlistId,
  revision: 3,
  archived: false,
  metadata: { name: 'Jams', description: null, crossfade_ms: 8000 },
  segments: [
    {
      segment_id: segmentId,
      rank: 'a0',
      entries: [
        { entry_id: clipId, track_id: trackId, rank: 'a0', start_ms: 60_000, end_ms: 180_000 },
        { entry_id: wholeId, track_id: trackId, rank: 'a1', start_ms: null, end_ms: null },
      ],
    },
  ],
  created_at: '2026-12-05T00:00:00Z',
  updated_at: '2026-12-05T00:00:00Z',
  history_generation: 'generation-a',
};

describe('playlist range sync', () => {
  let directory: string;
  let realm: Realm;

  const entry = (id: string) => realm.objectForPrimaryKey(PlaylistEntry, id)!;
  const playlist = () => realm.objectForPrimaryKey(Playlist, playlistId)!;
  const unsent = () =>
    realm
      .objects(PlaylistOperation)
      .filtered('playlistId == $0', playlistId)
      .sorted('localSequence')
      .map((op) => JSON.parse(op.operationJson));

  beforeEach(async () => {
    directory = mkdtempSync(join(tmpdir(), 'relisten-range-sync-'));
    realm = await Realm.open({
      path: join(directory, 'playlists.realm'),
      schemaVersion: 1,
      schema: [...PLAYLIST_REALM_MODELS, ...FAVORITE_REALM_MODELS, SourceTrackDuration],
    });
    realm.write(() => {
      const now = new Date();
      const row = realm.create(Playlist, {
        playlistId,
        name: 'Jams',
        createdAt: now,
        updatedAt: now,
        ownerUserId: owner,
        libraryUserId: owner,
        serverState: 'synced',
      });
      applySnapshot(realm, row, snapshot);
      claimDevicePlaylists(realm, owner);
    });
  });

  afterEach(() => {
    realm.close();
    rmSync(directory, { recursive: true, force: true });
  });

  function startSync(api: AuthorizedAccountsApiClient) {
    const account = {
      scopeId: owner,
      userId: owner,
      generation: 1,
      nativeSessionId: 'session',
      isAuthenticated: true,
    };
    const service = new PlaylistSyncService(realm, api, {
      capture: () => account,
      getSnapshot: () => account,
      subscribe: () => () => {},
      isCurrent: () => true,
    });
    service.start();
    service.updateEnvironment({ account, appIsActive: true, canMakeNetworkRequests: true });
    return service;
  }

  it('keeps a split together across the batch limit', async () => {
    realm.write(() => {
      for (let i = 0; i < 499; i++) {
        appendOperation(realm, playlist(), { type: 'update_metadata', name: 'Demo' + i });
      }
    });
    splitEntry(realm, playlistId, clipId, 90_000, 300_000);
    const sent: WireOperation[][] = [];
    const service = startSync({
      request: async (path: string, init: RequestInit) => {
        if (path.endsWith('operations:batch')) {
          const batch: WireOperation[] = JSON.parse(String(init.body)).operations;
          sent.push(batch);
          return {
            history_generation: snapshot.history_generation,
            head_revision: 3,
            results: batch.map((op) => ({
              operation_id: op.operation_id,
              status: 'no_op',
              revision: null,
            })),
          };
        }
        return snapshot;
      },
    } as unknown as AuthorizedAccountsApiClient);
    try {
      service.flush();
      await vi.waitFor(() => expect(sent).toHaveLength(2));
      expect(sent[0]).toHaveLength(499);
      expect(sent[1].map((op) => op.operation_type)).toEqual(['update_entry', 'insert_entries']);
    } finally {
      service.stop();
    }
  });

  it('keeps both clips when the combined note would exceed the server limit', () => {
    splitEntry(realm, playlistId, clipId, 90_000, 300_000);
    const second = orderedGroups(readPlaylistSnapshot(realm, playlistId))[0].entries[1].entryId;
    setEntryDescription(realm, playlistId, clipId, 'a'.repeat(1000));
    setEntryDescription(realm, playlistId, second, 'b'.repeat(1000));
    const before = unsent();
    expect(() => joinEntries(realm, playlistId, clipId, second)).toThrow(/Notes can be at most/);
    expect(unsent()).toEqual(before);
    expect(entry(second).live).toBe(true);
  });

  it('refreshes a rejected trim even before the library feed announces the newer revision', async () => {
    setEntryRange(realm, playlistId, clipId, { endMs: 90_000 });
    const remote = structuredClone(snapshot);
    remote.revision++;
    remote.segments[0].entries[0].start_ms = 89_000;
    const service = startSync({
      request: async (path: string) => {
        if (path.endsWith('operations:batch')) {
          throw new AccountsApiError('Range too short', 422, 'invalid_playlist_operation', false);
        }
        return remote;
      },
    } as unknown as AuthorizedAccountsApiClient);
    try {
      service.flush();
      await vi.waitFor(() => expect(entry(clipId).startMs).toBe(89_000));
      expect(entry(clipId).endMs).toBe(180_000);
    } finally {
      service.stop();
    }
  });

  it('discards an impossible split on pull and keeps later edits', () => {
    splitEntry(realm, playlistId, clipId, 90_000, 300_000);
    setEntryDescription(realm, playlistId, wholeId, 'Encore');
    const remote = structuredClone(snapshot);
    remote.revision++;
    remote.segments[0].entries[0].start_ms = 89_000;
    realm.write(() => applySnapshot(realm, playlist(), remote));
    expect(playlist().appliedRevision).toBe(4);
    expect(playlist().entryCount).toBe(2);
    expect(entry(clipId).endMs).toBe(180_000);
    expect(unsent()).toEqual([{ type: 'update_entry', entryId: wholeId, description: 'Encore' }]);
  });

  it('keeps the surviving clip when another device deletes the first half of a pending join', () => {
    const remote = structuredClone(snapshot);
    remote.segments[0].entries[1].start_ms = 180_000;
    realm.write(() => applySnapshot(realm, playlist(), remote));
    expect(joinEntries(realm, playlistId, clipId, wholeId)).toBe(true);
    remote.segments[0].entries.shift();
    remote.revision++;
    realm.write(() => applySnapshot(realm, playlist(), remote));
    expect(entry(wholeId).live).toBe(true);
    expect(unsent()).toEqual([]);
  });

  it('resyncs owned and followed ranges skipped by an older build at the same revision', async () => {
    const followedEntryId = createUuidV7TypedId('playlist_entry');
    const published = {
      ...snapshot,
      playlist_id: createUuidV7TypedId('playlist'),
      owner: { id: createUuidV7TypedId('user'), username: 'another' },
      public_code: '0123456789abcdef0123456789abcdef',
      segments: [
        {
          segment_id: createUuidV7TypedId('playlist_segment'),
          rank: 'a0',
          entries: [{ entry_id: followedEntryId, track_id: trackId, rank: 'a0', start_ms: 42000 }],
        },
      ],
    };
    realm.write(() => {
      storeConfirmedFollow(realm, owner, published);
      for (const id of [clipId, followedEntryId]) {
        entry(id).canonicalStartMs = undefined;
        entry(id).startMs = undefined;
      }
    });
    const api = {
      request: async () => snapshot,
      requestAnonymously: async () => published,
    } as unknown as AuthorizedAccountsApiClient;
    const service = startSync(api);
    try {
      expect(service.resyncPlaylists()).toBe(2);
      await vi.waitFor(() => {
        expect(entry(clipId).startMs).toBe(60000);
        expect(entry(followedEntryId).startMs).toBe(42000);
      });
    } finally {
      service.stop();
    }
  });

  it('stores a snapshot’s ranges and crossfade as confirmed and displayed', () => {
    expect(entry(clipId).canonicalStartMs).toBe(60_000);
    expect(entry(clipId).startMs).toBe(60_000);
    expect(entry(clipId).endMs).toBe(180_000);
    expect(entry(wholeId).startMs).toBeNull();
    expect(entry(wholeId).endMs).toBeNull();
    expect(playlist().crossfadeMs).toBe(8000);
  });

  it('splits the selected occurrence, preserves the range and both notes on join, and undoes the join', () => {
    const entries = () => orderedGroups(readPlaylistSnapshot(realm, playlistId))[0].entries;
    expect(splitEntry(realm, playlistId, clipId, 62_000, 300_000)).toBe(false);
    expect(unsent()).toEqual([]);
    expect(splitEntry(realm, playlistId, clipId, 90_000, 300_000)).toBe(true);
    const second = entries()[1].entryId;
    expect(entries()).toMatchObject([
      { entryId: clipId, startMs: 60_000, endMs: 90_000 },
      { entryId: second, trackId, startMs: 90_000, endMs: 180_000 },
      { entryId: wholeId },
    ]);
    setEntryDescription(realm, playlistId, clipId, 'Intro');
    setEntryDescription(realm, playlistId, second, 'Peak');
    expect(joinEntries(realm, playlistId, clipId, second)).toBe(true);
    expect(entries()).toMatchObject([
      { entryId: clipId, startMs: 60_000, endMs: 180_000, description: 'Intro\n\nPeak' },
      { entryId: wholeId },
    ]);
    expect(undoForLatestEdit(playlistId)(realm)).toBe('undone');
    expect(entries()[1]).toMatchObject({ entryId: second, description: 'Peak' });
  });

  it('retains an explicit off setting and clip boundaries when duplicating a playlist', () => {
    updatePlaylistDetails(realm, playlistId, { crossfadeMs: 0 });
    const copy = duplicatePlaylist(realm, playlistId);
    expect(copy.crossfadeMs).toBe(0);
    expect(orderedGroups(readPlaylistSnapshot(realm, copy.playlistId))[0].entries[0]).toMatchObject(
      { trackId, startMs: 60_000, endMs: 180_000 }
    );
    expect(unsent()).toContainEqual({ type: 'update_metadata', crossfadeMs: 0 });
  });

  it('holds the default crossfade as absent', () => {
    realm.write(() =>
      applySnapshot(realm, playlist(), {
        ...snapshot,
        revision: 4,
        metadata: { ...snapshot.metadata, crossfade_ms: 4000 },
      })
    );
    expect(playlist().crossfadeMs).toBeNull();
  });

  it('trims on the device as one unsent edit, replayed over the confirmed range', () => {
    expect(setEntryRange(realm, playlistId, clipId, { endMs: 120_000.4 })).toBe(true);

    expect(entry(clipId).endMs).toBe(120_000);
    expect(entry(clipId).canonicalEndMs).toBe(180_000);
    expect(unsent()).toEqual([{ type: 'update_entry', entryId: clipId, endMs: 120_000 }]);
    expect(JSON.parse(JSON.stringify(toWireOperation('op', 3, unsent()[0]))).payload).toEqual({
      entry_id: clipId,
      end_ms: 120_000,
    });

    // A pull that changed nothing else keeps the pending trim on top.
    realm.write(() => applySnapshot(realm, playlist(), { ...snapshot, revision: 3 }));
    expect(entry(clipId).endMs).toBe(120_000);
    expect(entry(clipId).startMs).toBe(60_000);
  });

  it('clears an end with null, back to the file’s end', () => {
    setEntryRange(realm, playlistId, clipId, { endMs: null });

    expect(entry(clipId).endMs).toBeNull();
    expect(entry(clipId).startMs).toBe(60_000);
    expect(JSON.parse(JSON.stringify(toWireOperation('op', 3, unsent()[0]))).payload).toEqual({
      entry_id: clipId,
      end_ms: null,
    });
  });

  it('refuses a range under 5 seconds and writes nothing', () => {
    expect(() => setEntryRange(realm, playlistId, clipId, { endMs: 64_000 })).toThrow(
      'at least 5 seconds'
    );
    expect(entry(clipId).endMs).toBe(180_000);
    expect(unsent()).toEqual([]);
  });

  it('applies ranges from the changes feed', () => {
    realm.write(() =>
      applyChangesPage(realm, playlist(), {
        contract_version: 1,
        playlist_id: playlistId,
        head_revision: 4,
        revisions: [
          {
            revision: 4,
            kind: 'content',
            changes: [
              {
                type: 'entry_upserted',
                entry_id: wholeId,
                segment_id: segmentId,
                track_id: trackId,
                rank: 'a1',
                start_ms: 200_000,
              },
              { type: 'metadata_updated', name: 'Jams', description: null },
            ],
          },
        ],
        next_after_revision: 4,
        has_more: false,
        history_generation: 'generation-a',
      })
    );

    expect(entry(wholeId).startMs).toBe(200_000);
    expect(entry(wholeId).endMs).toBeNull();
    // A metadata change without a crossfade is the default.
    expect(playlist().crossfadeMs).toBeNull();
  });

  it('links only the timestamps inside a trimmed entry’s range', () => {
    realm.write(() => {
      realm.create('SourceTrack', { uuid: parseUuidTypedId(trackId, 'track'), duration: 600 });
    });
    realm.write(() => {
      const playlistRow = playlist();
      appendOperation(realm, playlistRow, {
        type: 'update_entry',
        entryId: clipId,
        description: 'Tease at 0:30, peak at 2:30 [here](#t=2:40), out at 3:30 [there](#t=4:00).',
      });
      rebuildDisplayed(realm, playlistId);
    });

    expect(entry(clipId).descriptionMarkdown).toBe(
      'Tease at 0:30, peak at [2:30](#t=2:30) [here](#t=2:40), out at 3:30 there.'
    );

    // Clearing the range links the rest.
    setEntryRange(realm, playlistId, clipId, { startMs: null, endMs: null });
    expect(entry(clipId).descriptionMarkdown).toBe(
      'Tease at [0:30](#t=0:30), peak at [2:30](#t=2:30) [here](#t=2:40), out at [3:30](#t=3:30) [there](#t=4:00).'
    );
  });

  it('includes ranges and the crossfade when creating the playlist on an account', () => {
    realm.write(() => issueCreateCommand(realm, playlist()));

    const command = realm.objects(PlaylistCommand).filtered('playlistId == $0', playlistId)[0];
    const request = JSON.parse(command.requestJson) as CreatePlaylistRequest;
    expect(request.metadata).toEqual({ name: 'Jams', description: null, crossfade_ms: 8000 });
    expect(request.segments[0].entries).toEqual([
      { entry_id: clipId, track_id: trackId, start_ms: 60_000, end_ms: 180_000 },
      { entry_id: wholeId, track_id: trackId },
    ]);
  });
});
