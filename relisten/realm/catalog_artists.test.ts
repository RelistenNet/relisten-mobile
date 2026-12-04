import Realm from 'realm';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('expo-file-system', () => ({
  Paths: { document: '/tmp', join: (...parts: string[]) => parts.join('/') },
}));
vi.mock('expo-crypto', () => ({
  getRandomValues: (bytes: Uint8Array<ArrayBuffer>) => globalThis.crypto.getRandomValues(bytes),
}));
vi.mock('@/relisten/events', () => ({ sharedStatsigClient: () => ({ logEvent: vi.fn() }) }));
vi.mock('@/relisten/util/logging', () => ({
  log: { extend: () => ({ info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() }) },
}));

import type { RelistenApiClient } from '@/relisten/api/client';
import type {
  CatalogReferenceRequest,
  CatalogReferenceResolution,
  CatalogResolveResponse,
} from '@/relisten/api/catalog/resolve';
import type {
  ArtistResource,
  ShowSummaryResource,
  YearResource,
} from '@/relisten/api/catalog/resources';
import { encodeUuidCatalogId } from '@/relisten/api/catalog/identity';
import { Artist } from '@/relisten/realm/models/artist';
import { Year } from '@/relisten/realm/models/year';
import { Show } from '@/relisten/realm/models/show';
import { Venue } from '@/relisten/realm/models/venue';
import { Tour } from '@/relisten/realm/models/tour';
import { Song } from '@/relisten/realm/models/song';
import { Source } from '@/relisten/realm/models/source';
import { SourceSet } from '@/relisten/realm/models/source_set';
import { SourceTrack } from '@/relisten/realm/models/source_track';
import { SourceTrackOfflineInfo } from '@/relisten/realm/models/source_track_offline_info';
import {
  Popularity,
  PopularityWindow,
  PopularityWindows,
} from '@/relisten/realm/models/popularity';
import { CATALOG_REALM_MODELS } from '@/relisten/realm/models/catalog';
import { applyResolvedEntities } from '@/relisten/realm/catalog_apply';
import {
  ensureCatalogArtist,
  ensureCatalogArtistBySlug,
  ensureCatalogArtists,
  keepRowsWithStoredArtists,
} from '@/relisten/realm/catalog_artists';
import { resolveCatalogBatch } from '@/relisten/realm/catalog_resolution';

const config: Realm.Configuration = {
  path: '/tmp/relisten-catalog-artists-test.realm',
  schema: [
    Artist,
    Year,
    Show,
    Venue,
    Tour,
    Song,
    Source,
    SourceSet,
    SourceTrack,
    SourceTrackOfflineInfo,
    Popularity,
    PopularityWindow,
    PopularityWindows,
    ...CATALOG_REALM_MODELS,
  ],
};

const timestamp = '2026-12-03T00:00:00.000Z';
const uuid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const artistId = (n: number) => encodeUuidCatalogId(uuid(n), 'artist');

function artist(n: number): ArtistResource {
  return {
    popularity: null,
    id: artistId(n),
    name: `Artist ${n}`,
    slug: `artist-${n}`,
    sort_name: `Artist ${n}`,
    musicbrainz_id: null,
    featured: 2,
    show_count: 1,
    source_count: 1,
    created_at: timestamp,
    updated_at: timestamp,
    features: '16646143',
    upstream_sources: [],
  };
}

function year(n: number): YearResource {
  return {
    popularity: null,
    id: encodeUuidCatalogId(uuid(0x100 + n), 'year'),
    artist_id: artistId(n),
    show_count: 1,
    source_count: 1,
    duration: 9000,
    avg_duration: 9000,
    avg_rating: 4.5,
    year: '1977',
    created_at: timestamp,
    updated_at: timestamp,
  };
}

function show(n: number): ShowSummaryResource {
  return {
    id: encodeUuidCatalogId(uuid(0x200 + n), 'show'),
    artist_id: artistId(n),
    year_id: year(n).id,
    tour_id: null,
    date: timestamp,
    display_date: '1977-05-08',
    avg_rating: 4.5,
    avg_duration: 9000,
    most_recent_source_updated_at: timestamp,
    has_soundboard_source: true,
    has_streamable_flac_source: false,
    source_count: 1,
    popularity: null,
    created_at: timestamp,
    updated_at: timestamp,
    imported_venue: null,
    artist_venue: null,
    year: null,
    tour: null,
    era: null,
  } as ShowSummaryResource;
}

function entities(change: Partial<CatalogResolveResponse['entities']> = {}) {
  return {
    artists: [],
    years: [],
    tours: [],
    imported_venues: [],
    imported_songs: [],
    artist_venues: [],
    shows: [],
    sources: [],
    source_sets: [],
    tracks: [],
    venues: [],
    songs: [],
    ...change,
  } as CatalogResolveResponse['entities'];
}

function answer(
  request: CatalogReferenceRequest,
  available: boolean,
  artist_id: string | null = null
): CatalogReferenceResolution {
  return {
    kind: request.kind,
    scheme: 'v4',
    id: request.id,
    artist_id,
    availability: available ? 'available' : 'unavailable',
    target: available ? { kind: request.kind, id: request.id } : null,
    reason: available ? null : 'not_found',
  };
}

/** A catalog that knows the given artists, by number. */
function artistCatalog(known: number[]) {
  const knownIds = new Map<string, number>(known.map((n) => [artistId(n), n]));
  return vi.fn(async (request: CatalogReferenceRequest[]) => ({
    data: {
      references: request.map((ref) => answer(ref, knownIds.has(ref.id))),
      entities: entities({
        artists: request
          .filter((ref) => knownIds.has(ref.id))
          .map((ref) => artist(knownIds.get(ref.id)!)),
      }),
    },
  }));
}

function apiWith(resolve: ReturnType<typeof vi.fn>) {
  return { resolveCatalogReferences: resolve } as unknown as RelistenApiClient;
}

describe('ensureCatalogArtists', () => {
  let realm: Realm;

  beforeEach(() => {
    Realm.deleteFile(config);
    realm = new Realm(config);
  });

  afterEach(() => {
    realm.close();
  });

  afterAll(() => {
    Realm.deleteFile(config);
  });

  it('fetches only missing artists in one request', async () => {
    realm.write(() => applyResolvedEntities(realm, entities({ artists: [artist(1)] })));
    const resolve = artistCatalog([1, 2, 3]);

    const outcomes = await ensureCatalogArtists(realm, apiWith(resolve), [
      uuid(1),
      uuid(2),
      uuid(3),
      uuid(2),
    ]);

    expect(resolve).toHaveBeenCalledTimes(1);
    expect(resolve.mock.calls[0][0].map((ref: CatalogReferenceRequest) => ref.id)).toEqual([
      artistId(2),
      artistId(3),
    ]);
    expect([...outcomes]).toEqual([
      [uuid(1), 'stored'],
      [uuid(2), 'fetched'],
      [uuid(3), 'fetched'],
    ]);
    expect(realm.objectForPrimaryKey(Artist, uuid(3))?.name).toBe('Artist 3');
  });

  it('splits 1,201 artists into three requests', async () => {
    const numbers = Array.from({ length: 1201 }, (_, index) => index + 1);
    const resolve = artistCatalog(numbers);

    const outcomes = await ensureCatalogArtists(realm, apiWith(resolve), numbers.map(uuid));

    expect(resolve.mock.calls.map(([request]) => request.length)).toEqual([500, 500, 201]);
    expect([...outcomes.values()].every((outcome) => outcome === 'fetched')).toBe(true);
  });

  it('reports an artist the catalog does not have as unavailable', async () => {
    const outcomes = await ensureCatalogArtists(realm, apiWith(artistCatalog([1])), [
      uuid(1),
      uuid(2),
    ]);

    expect(outcomes.get(uuid(2))).toBe('unavailable');
    await expect(ensureCatalogArtist(realm, apiWith(artistCatalog([1])), uuid(2))).rejects.toThrow(
      'unavailable'
    );
  });

  it('a transport failure stores nothing and stays retryable', async () => {
    const failing = vi.fn(async () => ({ error: { error: new Error('offline') } }));

    const outcomes = await ensureCatalogArtists(realm, apiWith(failing), [uuid(1)]);

    expect(outcomes.get(uuid(1))).toBe('failed');
    expect(realm.objects(Artist)).toHaveLength(0);
    await expect(
      ensureCatalogArtists(realm, apiWith(artistCatalog([1])), [uuid(1)])
    ).resolves.toEqual(new Map([[uuid(1), 'fetched']]));
  });

  it('a malformed reply fails only its batch and stores nothing from it', async () => {
    const numbers = Array.from({ length: 501 }, (_, index) => index + 1);
    const catalog = artistCatalog(numbers);
    const resolve = vi.fn(async (request: CatalogReferenceRequest[]) => {
      const reply = await catalog(request);
      if (request.length === 500) {
        reply.data.references = reply.data.references.map((ref) => ({
          ...ref,
          scheme: 'legacy_slug' as const,
        }));
      }

      return reply;
    });

    const outcomes = await ensureCatalogArtists(realm, apiWith(resolve), numbers.map(uuid));

    expect(outcomes.get(uuid(1))).toBe('failed');
    expect(outcomes.get(uuid(501))).toBe('fetched');
    expect(realm.objectForPrimaryKey(Artist, uuid(1))).toBeNull();
  });

  it('a show feed keeps its other shows when one owner is unavailable', async () => {
    const shows = [show(1), show(2)];

    const kept = await keepRowsWithStoredArtists(realm, apiWith(artistCatalog([1])), shows);

    expect(kept.map((row) => row.artist_id)).toEqual([artistId(1)]);
  });

  it('a feed whose artists could not be checked fails instead of shrinking', async () => {
    const failing = vi.fn(async () => ({ error: { error: new Error('offline') } }));

    await expect(keepRowsWithStoredArtists(realm, apiWith(failing), [show(1)])).rejects.toThrow();
  });

  it('a resolve batch with one unavailable parent stores the rest and reports that branch unavailable', async () => {
    const showRequests: CatalogReferenceRequest[] = [show(1), show(2)].map((row) => ({
      kind: 'show',
      scheme: 'v4',
      id: row.id,
    }));
    const artists = artistCatalog([1]);
    const resolve = vi.fn(async (request: CatalogReferenceRequest[]) =>
      request[0].kind === 'artist'
        ? artists(request)
        : {
            data: {
              // Like the server, a show reference carries no artist scope.
              references: request.map((ref) => answer(ref, true)),
              entities: entities({ years: [year(1), year(2)], shows: [show(1), show(2)] }),
            },
          }
    );

    const references = await resolveCatalogBatch(realm, apiWith(resolve), showRequests);

    expect(references?.map((ref) => ref.availability)).toEqual(['available', 'unavailable']);
    expect(realm.objectForPrimaryKey(Show, uuid(0x201))).not.toBeNull();
    expect(realm.objectForPrimaryKey(Show, uuid(0x202))).toBeNull();
    expect(realm.objectForPrimaryKey(Year, uuid(0x102))).toBeNull();
  });
  it('resolves an artist by legacy slug', async () => {
    const resolve = vi.fn(async (request: CatalogReferenceRequest[]) => ({
      data: {
        references: request.map((ref) => ({
          kind: 'artist',
          scheme: ref.scheme,
          id: ref.id,
          artist_id: null,
          availability: ref.id === 'artist-7' ? 'available' : 'unavailable',
          target: ref.id === 'artist-7' ? { kind: 'artist', id: artistId(7) } : null,
          reason: null,
        })),
        entities: entities({
          artists: request.some((ref) => ref.id === 'artist-7') ? [artist(7)] : [],
        }),
      },
    }));

    const found = await ensureCatalogArtistBySlug(realm, apiWith(resolve), 'artist-7');

    expect(resolve.mock.calls[0][0]).toEqual([
      { kind: 'artist', scheme: 'legacy_slug', id: 'artist-7' },
    ]);
    expect(found?.uuid).toBe(uuid(7));
    await expect(
      ensureCatalogArtistBySlug(realm, apiWith(resolve), 'no-such-band')
    ).resolves.toBeNull();

    // A stored artist opens without a request.
    resolve.mockClear();
    await ensureCatalogArtistBySlug(realm, apiWith(resolve), 'artist-7');
    expect(resolve).not.toHaveBeenCalled();
  });
});
