import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, afterEach, expect, it, vi } from 'vitest';

const directory = mkdtempSync(join(tmpdir(), 'legacy library '));
const database = join(directory, 'default.realm');

afterAll(() => rmSync(directory, { recursive: true, force: true }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

vi.mock('@/relisten/util/logging', () => ({
  log: { extend: () => ({ info: vi.fn(), error: vi.fn() }) },
}));
vi.mock('expo-file-system', () => ({
  File: class extends Blob {
    constructor() {
      super([readFileSync(database)]);
    }
    uri = pathToFileURL(database).href;
    name = 'default.realm';
    exists = true;
  },
  Directory: class {},
  Paths: { document: {}, info: () => ({ exists: false }) },
}));

// Created with build 6020's schema and Realm 12.14.2. Both files are 16 KiB.
it('skips the empty v6 database before prompting or uploading', async () => {
  copyFileSync(new URL('./fixtures/v6-empty.realm', import.meta.url), database);
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const { legacyDatabaseExists, loadLegacyDatabaseContents } = await import('./old_ios_schema');
  await expect(legacyDatabaseExists()).resolves.toBe(false);
  await expect(loadLegacyDatabaseContents()).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
});

it('still offers migration when the local reader cannot open the file', async () => {
  writeFileSync(database, new Uint8Array(16 * 1024));
  const { legacyDatabaseExists } = await import('./old_ios_schema');
  await expect(legacyDatabaseExists()).resolves.toBe(true);
});

it('keeps a rejected legacy import retryable instead of reporting an empty library', async () => {
  copyFileSync(new URL('./fixtures/v6-favorite.realm', import.meta.url), database);
  const { loadLegacyDatabaseContents } = await import('./old_ios_schema');
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ error: 'Unable to read database or unsupported version' }, { status: 400 })
    )
    .mockResolvedValueOnce(
      Response.json({
        success: true,
        data: {
          artistUuids: ['artist'],
          trackUuids: [],
          showUuids: [],
          sources: [],
          offlineTracksBySource: {},
        },
      })
    );
  vi.stubGlobal('fetch', fetch);
  await expect(loadLegacyDatabaseContents()).rejects.toThrow('HTTP 400');
  await expect(loadLegacyDatabaseContents()).resolves.toMatchObject({ artistUuids: ['artist'] });
});
