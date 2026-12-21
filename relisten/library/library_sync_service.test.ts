/// <reference types="node" />
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Realm from 'realm';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

vi.mock('@/relisten/util/logging', () => ({
  log: { extend: () => ({ info: vi.fn(), warn: vi.fn() }) },
}));
vi.mock('@/relisten/accounts/account_context', async () => ({
  StaleAccountScopeError: (await import('@/relisten/accounts/account_scope_store'))
    .StaleAccountScopeError,
}));
vi.mock('expo-crypto', () => ({
  getRandomValues: (bytes: Uint8Array<ArrayBuffer>) => globalThis.crypto.getRandomValues(bytes),
}));

import { LibrarySyncService } from './library_sync_service';
import { FavoriteRepository } from './favorite_repository';
import { AccountsApiError } from '@/relisten/accounts/api/accounts_api_client';
import { FAVORITE_REALM_MODELS, FavoriteSyncRunStatus } from '@/relisten/realm/models/library';
import { formatUuidTypedId } from '@/relisten/util/typed_uuid_id';

const userA = formatUuidTypedId('user', '01890a5d-ac96-774b-bcce-b302099a8051');
const account = {
  scopeId: userA,
  userId: userA,
  generation: 1,
  nativeSessionId: 'session',
  isAuthenticated: true,
};
const scope = {
  subscribe: () => () => {},
  capture: () => account,
  isCurrent: (capture: { scopeId: string; generation: number }) =>
    capture.scopeId === account.scopeId && capture.generation === account.generation,
};

/** Library sync with favorites and play history each failing or not, as a test sets. */
describe('library sync steps', () => {
  let directory: string;
  let realm: Realm;
  let libraryRequest: ReturnType<typeof vi.fn>;
  let playPull: { pull: ReturnType<typeof vi.fn> };
  let service: LibrarySyncService;

  const settle = async () => {
    for (let index = 0; index < 20; index++) {
      await Promise.resolve();
    }
  };
  const favoritesStatus = () =>
    realm.objects<{ runStatus: string }>('FavoriteSyncState').filtered('scopeId == $0', userA)[0]
      ?.runStatus;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    directory = mkdtempSync(join(tmpdir(), 'relisten-library-sync-'));
    realm = await Realm.open({
      path: join(directory, 'library.realm'),
      schemaVersion: 1,
      schema: [...FAVORITE_REALM_MODELS],
    });
    const repository = new FavoriteRepository(realm, scope);
    libraryRequest = vi.fn();
    playPull = { pull: vi.fn(async () => 'complete') };
    const adapter = {
      applySnapshot: vi.fn(),
      applyChanges: vi.fn(),
      syncNextBatch: vi.fn(async () => false),
    };
    service = new LibrarySyncService(
      repository,
      adapter as never,
      { request: libraryRequest } as never,
      playPull as never
    );
  });

  afterEach(() => {
    service.stop();
    vi.useRealTimers();
    realm.close();
    rmSync(directory, { recursive: true, force: true });
  });

  const start = async () => {
    service.start();
    service.updateEnvironment({ account, appIsActive: true, canMakeNetworkRequests: true });
    await settle();
  };

  it('keeps favorites saved when the play pull fails, and retries the pull after 30 seconds', async () => {
    libraryRequest.mockResolvedValue({});
    playPull.pull.mockRejectedValueOnce(new Error('resolver 503'));

    await start();

    expect(service.getHistoryStatus()).toBe('failed');
    expect(favoritesStatus()).toBe(FavoriteSyncRunStatus.Saved);
    expect(playPull.pull).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(29_000);
    await settle();
    expect(playPull.pull).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1_000);
    await settle();
    expect(playPull.pull.mock.calls.length).toBeGreaterThan(1);
    expect(favoritesStatus()).toBe(FavoriteSyncRunStatus.Saved);

    expect(service.getHistoryStatus()).toBe('ready');
    // Once it succeeds, nothing pulls again until something asks.
    const settled = playPull.pull.mock.calls.length;
    await vi.advanceTimersByTimeAsync(300_000);
    await settle();
    expect(playPull.pull).toHaveBeenCalledTimes(settled);
  });

  it('still pulls play history when favorites fail', async () => {
    libraryRequest.mockRejectedValue(new AccountsApiError('down', 503, null, true));

    await start();

    expect(favoritesStatus()).toBe(FavoriteSyncRunStatus.NeedsAttention);
    expect(playPull.pull).toHaveBeenCalledTimes(1);

    // While favorites wait out their retry, opening history still pulls plays.
    service.requestPlayHistoryPull();
    await settle();
    expect(playPull.pull).toHaveBeenCalledTimes(2);
  });

  it('opening history pulls plays without syncing favorites', async () => {
    libraryRequest.mockResolvedValue({});
    await start();
    const libraryCalls = libraryRequest.mock.calls.length;

    service.requestPlayHistoryPull();
    await settle();

    expect(playPull.pull).toHaveBeenCalledTimes(2);
    expect(libraryRequest).toHaveBeenCalledTimes(libraryCalls);
  });
});
