import Realm from 'realm';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CatalogReferenceRequest } from '@/relisten/api/catalog/resolve';

vi.mock('expo-crypto', () => ({
  randomUUID: () => globalThis.crypto.randomUUID(),
}));

const resolveCatalogBatch = vi.fn();
vi.mock('@/relisten/realm/catalog_resolution', () => ({
  MAX_REFERENCES_PER_REQUEST: 2,
  resolveCatalogBatch: (...args: unknown[]) => resolveCatalogBatch(...args),
}));

import { CatalogResolverRequestError } from '@/relisten/api/catalog/resolver_error';
import { PlaybackHistoryEntry } from '@/relisten/realm/models/history/playback_history_entry';
import { RewindTrackOutcome } from '@/relisten/realm/models/rewind/rewind_track_outcome';
import { prepareRewindHistory } from '@/relisten/rewind/prepare_rewind_history';
import { parseUuidTypedId } from '@/relisten/util/typed_uuid_id';

const TEST_REALM_PATH = '/tmp/relisten-prepare-rewind-test.realm';
const trackUuid = (n: number) => `01890a5d-ac96-774b-bcce-b302099a80${String(n).padStart(2, '0')}`;

const config: Realm.Configuration = {
  path: TEST_REALM_PATH,
  schema: [
    {
      name: 'SourceTrack',
      primaryKey: 'uuid',
      properties: { uuid: 'string', normalization: 'TrackNormalization?' },
    },
    { name: 'TrackNormalization', embedded: true, properties: { state: 'string' } },
    { name: 'Artist', primaryKey: 'uuid', properties: { uuid: 'string' } },
    { name: 'Show', primaryKey: 'uuid', properties: { uuid: 'string' } },
    { name: 'Source', primaryKey: 'uuid', properties: { uuid: 'string' } },
    PlaybackHistoryEntry,
    RewindTrackOutcome,
  ],
};

/** Answers each track reference as listed, and normalizes the available ones. */
function answer(realm: Realm, availability: Record<string, 'available' | 'unavailable'>) {
  return async (
    _realm: Realm,
    _api: unknown,
    batch: CatalogReferenceRequest[],
    options: { applyAlso?: (references: unknown[]) => void }
  ) => {
    const references = batch.map((reference) => {
      const uuid = parseUuidTypedId(reference.id, 'track')!;
      const state = availability[uuid] ?? 'available';
      return {
        ...reference,
        artist_id: null,
        availability: state,
        target: state === 'available' ? { kind: 'track', id: reference.id } : null,
        reason: state === 'unavailable' ? 'no_audio' : null,
      };
    });
    realm.write(() => {
      for (const reference of references) {
        if (reference.availability === 'available') {
          realm.create(
            'SourceTrack',
            { uuid: parseUuidTypedId(reference.id, 'track'), normalization: { state: 'matched' } },
            Realm.UpdateMode.Modified
          );
        }
      }
      options.applyAlso?.(references);
    });
    return references;
  };
}

describe('prepareRewindHistory', () => {
  let realm: Realm;
  const now = new Date('2026-12-15T12:00:00Z');
  const run = () =>
    prepareRewindHistory(realm, {} as never, {
      owner: null,
      year: 2026,
      online: true,
      now: () => now,
    });
  const outcome = (n: number) =>
    realm.objectForPrimaryKey(RewindTrackOutcome, trackUuid(n))?.outcome;
  const requestedUuids = () =>
    resolveCatalogBatch.mock.calls.flatMap(([, , batch]) =>
      (batch as CatalogReferenceRequest[]).map((reference) =>
        parseUuidTypedId(reference.id, 'track')
      )
    );

  beforeEach(() => {
    if (Realm.exists(config)) Realm.deleteFile(config);
    realm = new Realm(config);
    resolveCatalogBatch.mockReset();
    realm.write(() => {
      const artist = realm.create('Artist', { uuid: 'artist' });
      const show = realm.create('Show', { uuid: 'show' });
      const source = realm.create('Source', { uuid: 'source' });
      for (let n = 1; n <= 5; n++) {
        const track = realm.create('SourceTrack', { uuid: trackUuid(n) });
        realm.create('PlaybackHistoryEntry', {
          uuid: `entry-${n}`,
          playbackFlags: 0,
          createdAt: now,
          playbackStartedAt: new Date('2026-06-01T12:00:00Z'),
          sourceTrack: track,
          artist,
          show,
          source,
        });
      }
    });
  });

  afterEach(() => {
    realm.close();
  });

  afterAll(() => {
    if (Realm.exists(config)) Realm.deleteFile(config);
  });

  it('records unavailable and no-audio tracks and stores the rest', async () => {
    resolveCatalogBatch.mockImplementation(answer(realm, { [trackUuid(2)]: 'unavailable' }));

    const result = await run();

    expect(result).toMatchObject({ candidates: 5, resolved: 4, unavailable: 1, failed: 0 });
    expect(outcome(2)).toBe('unavailable');
    expect(outcome(1)).toBe('resolved');
  });

  it('asks again only for failed tracks on the next open', async () => {
    resolveCatalogBatch
      .mockImplementationOnce(answer(realm, { [trackUuid(2)]: 'unavailable' }))
      .mockRejectedValueOnce(new Error('network'))
      .mockImplementation(answer(realm, {}));

    await run();
    resolveCatalogBatch.mockClear();
    await run();

    // Batch two (tracks 3 and 4) failed; track 2 is unavailable and not due for 30 days.
    expect(requestedUuids().sort()).toEqual([trackUuid(3), trackUuid(4)]);
  });

  it('stops at a 503 and reports what it has', async () => {
    resolveCatalogBatch
      .mockImplementationOnce(answer(realm, {}))
      .mockRejectedValueOnce(new CatalogResolverRequestError(503))
      .mockImplementation(answer(realm, {}));

    const result = await run();

    expect(resolveCatalogBatch).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({ resolved: 2, failed: 2, stoppedEarly: true });
  });

  it('requests nothing offline', async () => {
    const result = await prepareRewindHistory(realm, {} as never, {
      owner: null,
      year: 2026,
      online: false,
    });

    expect(resolveCatalogBatch).not.toHaveBeenCalled();
    expect(result.candidates).toBe(0);
  });
});
