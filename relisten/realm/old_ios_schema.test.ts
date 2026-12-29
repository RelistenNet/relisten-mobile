import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import Realm from 'realm';
import { afterAll, afterEach, expect, it, vi } from 'vitest';

const directory = mkdtempSync(join(tmpdir(), 'legacy library '));
const path = join(directory, 'default.realm');

vi.mock('expo-file-system', () => ({
  File: class extends globalThis.File {
    constructor() {
      super([readFileSync(path)], 'default.realm');
    }
    uri = pathToFileURL(path).href;
    exists = true;
  },
  Directory: class {},
  Paths: { document: {}, info: () => ({ exists: false }) },
}));
vi.mock('@/relisten/util/logging', () => ({ log: { extend: () => ({ info: vi.fn() }) } }));

afterEach(() => {
  vi.resetModules();
  vi.restoreAllMocks();
  rmSync(path, { force: true });
});
afterAll(() => rmSync(directory, { recursive: true, force: true }));

function createLegacyLibrary(artist?: string) {
  const realm = new Realm({
    path,
    schemaVersion: 2,
    schema: [{ name: 'FavoritedArtist', properties: { uuid: 'string' } }],
  });
  if (artist) realm.write(() => realm.create('FavoritedArtist', { uuid: artist }));
  realm.close();
}

it('skips the empty library created by v6 before prompting or uploading', async () => {
  createLegacyLibrary();
  const upload = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response());
  const { legacyDatabaseExists, loadLegacyDatabaseContents } = await import('./old_ios_schema');
  await expect(legacyDatabaseExists()).resolves.toBe(false);
  await expect(loadLegacyDatabaseContents()).rejects.toThrow();
  expect(upload).not.toHaveBeenCalled();
});

it('offers server migration if the local reader cannot open the database', async () => {
  writeFileSync(path, new Uint8Array(16 * 1024));
  const { legacyDatabaseExists } = await import('./old_ios_schema');
  await expect(legacyDatabaseExists()).resolves.toBe(true);
});

it('lets a same-size library with a favorite retry a failed upload', async () => {
  createLegacyLibrary('artist');
  const { loadLegacyDatabaseContents } = await import('./old_ios_schema');
  const data = {
    artistUuids: ['artist'],
    trackUuids: [],
    showUuids: [],
    sources: [],
    offlineTracksBySource: {},
  };
  vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(new Response(null, { status: 400 }))
    .mockResolvedValueOnce(Response.json({ success: true, data }));
  await expect(loadLegacyDatabaseContents()).rejects.toThrow('HTTP 400');
  await expect(loadLegacyDatabaseContents()).resolves.toMatchObject({ artistUuids: ['artist'] });
});
