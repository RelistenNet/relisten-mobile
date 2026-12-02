import Realm from 'realm';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/relisten/util/logging', () => ({
  log: { extend: () => ({ info: vi.fn(), warn: vi.fn() }) },
}));

vi.mock('expo-crypto', () => ({
  randomUUID: () => globalThis.crypto.randomUUID(),
}));

const resolveCatalogBatch = vi.fn();
vi.mock('@/relisten/realm/catalog_resolution', () => ({
  MAX_REFERENCES_PER_REQUEST: 500,
  resolveCatalogBatch: (...args: unknown[]) => resolveCatalogBatch(...args),
}));

import { AccountPlayPull, type AccountPlay } from '@/relisten/history/account_play_pull';
import { AccountsApiError } from '@/relisten/accounts/api/accounts_api_client';
import { formatUuidTypedId } from '@/relisten/util/typed_uuid_id';
import { clearVisibleHistory } from '@/relisten/history/play_history_rows';
import { PlaybackHistoryEntry } from '@/relisten/realm/models/history/playback_history_entry';
import {
  ACCOUNT_PLAY_REALM_MODELS,
  AccountPlaySyncState,
  PendingAccountPlay,
} from '@/relisten/realm/models/history/account_play_sync';

const TEST_REALM_PATH = '/tmp/relisten-account-play-pull-test.realm';
const account = 'user_01890a5dac96774bbcceb302099a8051';
const storedTrackUuid = '01890a5d-ac96-774b-bcce-b302099a8001';
const newTrackUuid = '01890a5d-ac96-774b-bcce-b302099a8002';
const goneTrackUuid = '01890a5d-ac96-774b-bcce-b302099a8003';
const trackId = (uuid: string) => formatUuidTypedId('track', uuid);

class TestSourceTrack extends Realm.Object<TestSourceTrack> {
  static schema: Realm.ObjectSchema = {
    name: 'SourceTrack',
    primaryKey: 'uuid',
    properties: {
      uuid: 'string',
      artistUuid: 'string',
      showUuid: 'string',
      sourceUuid: 'string',
    },
  };
}

const entity = (name: string): Realm.ObjectSchema => ({
  name,
  primaryKey: 'uuid',
  properties: { uuid: 'string' },
});

const config: Realm.Configuration = {
  path: TEST_REALM_PATH,
  schema: [
    TestSourceTrack,
    entity('Artist'),
    entity('Show'),
    entity('Source'),
    PlaybackHistoryEntry,
    ...ACCOUNT_PLAY_REALM_MODELS,
  ],
};

function accountPlay(id: string, trackUuid: string, qualifiedAt = '2026-12-01T22:14:03.123456Z') {
  return {
    play_id: `play_01890a5dac96774bbcceb30209${id}`,
    track_id: trackId(trackUuid),
    qualified_at: qualifiedAt,
    started_at: '2026-12-01T22:09:51.004000Z',
    app_type: 3,
    offline: false,
    origin: 'live',
    playlist_id: null,
    playlist_entry_id: null,
    catalog_duration_ms: 412000,
  } satisfies AccountPlay;
}

const page = (plays: AccountPlay[], next = 'cursor-1', hasMore = false) => ({
  contract_version: 1,
  plays,
  next_cursor: next,
  has_more: hasMore,
});

describe('AccountPlayPull', () => {
  let realm: Realm;
  let request: ReturnType<typeof vi.fn>;
  let pull: AccountPlayPull;
  let current: boolean;
  const isCurrent = () => current;
  const run = () => pull.pull(account, isCurrent, () => false);
  const history = () => realm.objects(PlaybackHistoryEntry);
  const syncState = () => realm.objectForPrimaryKey(AccountPlaySyncState, account);

  const storeTrack = (uuid: string) =>
    realm.write(() => {
      for (const name of ['Artist', 'Show', 'Source']) {
        realm.create(name, { uuid: name }, Realm.UpdateMode.Modified);
      }
      realm.create(TestSourceTrack, {
        uuid,
        artistUuid: 'Artist',
        showUuid: 'Show',
        sourceUuid: 'Source',
      });
    });

  beforeEach(() => {
    if (Realm.exists(config)) Realm.deleteFile(config);
    realm = new Realm(config);
    storeTrack(storedTrackUuid);
    current = true;
    request = vi.fn();
    resolveCatalogBatch.mockReset();
    pull = new AccountPlayPull(
      realm,
      { request } as never,
      {} as never,
      () => new Date('2026-12-02T00:00:00Z')
    );
  });

  afterEach(() => {
    realm.close();
    if (Realm.exists(config)) Realm.deleteFile(config);
  });

  afterAll(() => {
    Realm.shutdown();
  });

  it("stores the account's plays as history rows that never upload, and skips its own", async () => {
    const own = accountPlay('01', storedTrackUuid);
    realm.write(() => {
      realm.create(PlaybackHistoryEntry, {
        uuid: 'recorded-here',
        playbackFlags: 0,
        publishedAt: new Date(),
        destinationUserId: account,
        playId: own.play_id,
        createdAt: new Date(own.qualified_at),
        playbackStartedAt: new Date(own.started_at),
        sourceTrack: realm.objects('SourceTrack').filtered('uuid == $0', storedTrackUuid)[0],
        artist: realm.objects('Artist').filtered('uuid == $0', 'Artist')[0],
        show: realm.objects('Show').filtered('uuid == $0', 'Show')[0],
        source: realm.objects('Source').filtered('uuid == $0', 'Source')[0],
      } as never);
    });
    const fromSonos = accountPlay('02', storedTrackUuid);
    request.mockResolvedValueOnce(page([own, fromSonos]));

    await run();

    expect(request).toHaveBeenCalledWith('/v1/history/plays?limit=1000');
    expect(history()).toHaveLength(2);
    const downloaded = history().filtered('fromAccount == true')[0];
    expect(downloaded).toMatchObject({
      playId: fromSonos.play_id,
      destinationUserId: account,
      createdAt: new Date(fromSonos.qualified_at),
      playbackStartedAt: new Date(fromSonos.started_at),
    });
    expect(downloaded.publishedAt).toBeInstanceOf(Date);
    expect(syncState()).toMatchObject({ cursor: 'cursor-1' });
    expect(syncState()?.completedAt).toBeInstanceOf(Date);
    expect(resolveCatalogBatch).not.toHaveBeenCalled();
  });

  it('keeps the cursor when the catalog request fails, so the page is fetched again', async () => {
    realm.write(() => realm.create(AccountPlaySyncState, { userId: account, cursor: 'cursor-0' }));
    request.mockResolvedValue(page([accountPlay('03', newTrackUuid)]));
    resolveCatalogBatch.mockRejectedValueOnce(new Error('503'));

    await expect(run()).rejects.toThrow('503');

    expect(history()).toHaveLength(0);
    expect(syncState()?.cursor).toBe('cursor-0');
  });

  it('stores the rest of a page and holds a play whose track is gone until a later retry', async () => {
    const resolvable = accountPlay('04', newTrackUuid);
    const gone = accountPlay('05', goneTrackUuid);
    request.mockResolvedValueOnce(page([resolvable, gone]));
    resolveCatalogBatch.mockImplementationOnce(async () => {
      storeTrack(newTrackUuid);
      return [
        { id: resolvable.track_id, availability: 'available', target: { id: resolvable.track_id } },
        { id: gone.track_id, availability: 'unavailable', target: null },
      ];
    });

    await run();

    expect(history().map((entry) => entry.playId)).toEqual([resolvable.play_id]);
    const pending = realm.objects(PendingAccountPlay);
    expect(pending.map((row) => row.playId)).toEqual([gone.play_id]);
    expect(syncState()?.cursor).toBe('cursor-1');

    // Thirty days on, the catalog has the track again.
    pull = new AccountPlayPull(
      realm,
      { request } as never,
      {} as never,
      () => new Date('2027-01-05T00:00:00Z')
    );
    request.mockResolvedValueOnce(page([], 'cursor-2'));
    resolveCatalogBatch.mockImplementationOnce(async () => {
      storeTrack(goneTrackUuid);
      return [{ id: gone.track_id, availability: 'available', target: { id: gone.track_id } }];
    });

    await run();

    expect(
      history()
        .map((entry) => entry.playId)
        .sort()
    ).toEqual([resolvable.play_id, gone.play_id].sort());
    expect(realm.objects(PendingAccountPlay)).toHaveLength(0);
  });

  it('writes nothing when the account changes or history is cleared during a page', async () => {
    const play = accountPlay('06', storedTrackUuid);
    request.mockImplementationOnce(async () => {
      current = false;
      return page([play]);
    });

    await expect(run()).rejects.toThrow();
    expect(history()).toHaveLength(0);
    expect(syncState()?.cursor).toBeUndefined();

    current = true;
    request.mockImplementationOnce(async () => {
      clearVisibleHistory(realm, account, new Date('2026-12-02T00:00:00Z'));
      return page([play]);
    });
    await run();

    expect(history()).toHaveLength(0);
    expect(syncState()?.cursor).toBe('cursor-1');
  });

  it('replays the feed from the start after the server rejects the cursor, keeping Clear History', async () => {
    const clearedBefore = new Date('2026-11-01T00:00:00Z');
    realm.write(() =>
      realm.create(AccountPlaySyncState, { userId: account, cursor: 'stale', clearedBefore })
    );
    const older = accountPlay('07', storedTrackUuid, '2026-10-01T00:00:00.000000Z');
    const newer = accountPlay('08', storedTrackUuid);
    request
      .mockRejectedValueOnce(
        new AccountsApiError('Cursor expired', 410, 'sync_cursor_expired', false)
      )
      .mockResolvedValueOnce(page([older, newer]));

    await run();

    expect(request.mock.calls.map(([path]) => path)).toEqual([
      '/v1/history/plays?limit=1000&after=stale',
      '/v1/history/plays?limit=1000',
    ]);
    expect(history().map((entry) => entry.playId)).toEqual([newer.play_id]);
    expect(syncState()?.clearedBefore).toEqual(clearedBefore);
  });
});
