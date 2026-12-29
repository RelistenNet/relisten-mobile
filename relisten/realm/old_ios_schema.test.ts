import { expect, it, vi } from 'vitest';
import { loadLegacyDatabaseContents } from './old_ios_schema';

vi.mock('@/relisten/util/logging', () => ({
  log: { extend: () => ({ info: vi.fn(), error: vi.fn() }) },
}));
vi.mock('expo-file-system', () => ({
  File: class extends Blob {
    constructor() {
      super();
    }
    uri = 'file:///default.realm';
    name = 'default.realm';
    exists = true;
  },
  Directory: class {},
  Paths: { document: {}, info: () => ({ exists: false }) },
}));

it('keeps a rejected legacy import retryable instead of reporting an empty library', async () => {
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
  try {
    await expect(loadLegacyDatabaseContents()).rejects.toThrow();
    await expect(loadLegacyDatabaseContents()).resolves.toMatchObject({
      artistUuids: ['artist'],
    });
  } finally {
    vi.unstubAllGlobals();
  }
});
