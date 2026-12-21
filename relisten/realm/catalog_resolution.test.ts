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
  CatalogReferenceResolution,
  CatalogResolveResponse,
} from '@/relisten/api/catalog/resolve';
import type { TrackResource } from '@/relisten/api/catalog/resources';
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
import { resolveCatalogBatch } from '@/relisten/realm/catalog_resolution';

const config: Realm.Configuration = {
  path: '/tmp/relisten-catalog-resolution-test.realm',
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

const timestamp = '2026-11-22T00:00:00.000Z';
const artistId = encodeUuidCatalogId('00000000-0000-4000-8000-000000000001', 'artist');
const yearId = encodeUuidCatalogId('00000000-0000-4000-8000-000000000002', 'year');
const showId = encodeUuidCatalogId('00000000-0000-4000-8000-000000000003', 'show');
const sourceId = encodeUuidCatalogId('00000000-0000-4000-8000-000000000004', 'source');
const setId = encodeUuidCatalogId('00000000-0000-4000-8000-000000000005', 'source_set');

const mp3Uuid = '00000000-0000-4000-8000-000000000010';
const flacUuid = '00000000-0000-4000-8000-000000000011';
const silentUuid = '00000000-0000-4000-8000-000000000012';
const withdrawnUuid = '00000000-0000-4000-8000-000000000013';
const trackId = (uuid: string) => encodeUuidCatalogId(uuid, 'track');

function track(uuid: string, position: number, change: Partial<TrackResource>): TrackResource {
  return {
    id: trackId(uuid),
    source_id: sourceId,
    source_set_id: setId,
    show_id: showId,
    artist_id: artistId,
    track_position: position,
    duration: 600,
    title: `Track ${position}`,
    slug: `track-${position}`,
    short_id: trackId(uuid).slice(-6),
    upstream_slug: `track-${position}`,
    normalized_slug: `track-${position}`,
    mp3_url: null,
    mp3_md5: null,
    flac_url: null,
    flac_md5: null,
    created_at: timestamp,
    updated_at: timestamp,
    normalization: { state: 'interpreted', reason: null, parts: [] },
    playable: true,
    ...change,
  };
}

function reference(
  uuid: string,
  availability: CatalogReferenceResolution['availability']
): CatalogReferenceResolution {
  return {
    kind: 'track',
    scheme: 'v4',
    id: trackId(uuid),
    artist_id: null,
    availability,
    target: availability === 'available' ? { kind: 'track', id: trackId(uuid) } : null,
    reason: null,
  };
}

/**
 * The catalog's answer to four tracks from one recording: an MP3 track, a
 * FLAC-only track, an `available` track whose audio is gone, and a withdrawn
 * track it returns no entity for.
 */
function mixedReply(): CatalogResolveResponse {
  return {
    references: [
      reference(mp3Uuid, 'available'),
      reference(flacUuid, 'available'),
      reference(silentUuid, 'available'),
      reference(withdrawnUuid, 'unavailable'),
    ],
    entities: {
      artists: [
        {
          popularity: null,
          id: artistId,
          name: 'Phish',
          slug: 'phish',
          sort_name: 'Phish',
          musicbrainz_id: null,
          featured: 1,
          show_count: 1,
          source_count: 1,
          created_at: timestamp,
          updated_at: timestamp,
          features: '16646143',
          upstream_sources: [],
        },
      ],
      years: [
        {
          popularity: null,
          id: yearId,
          artist_id: artistId,
          show_count: 1,
          source_count: 1,
          duration: 9000,
          avg_duration: 9000,
          avg_rating: 4.5,
          year: '2023',
          created_at: timestamp,
          updated_at: timestamp,
        },
      ],
      tours: [],
      imported_venues: [],
      imported_songs: [],
      artist_venues: [],
      shows: [
        {
          id: showId,
          artist_id: artistId,
          year_id: yearId,
          tour_id: null,
          date: timestamp,
          display_date: '2023-04-19',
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
        },
      ],
      sources: [
        {
          id: sourceId,
          artist_id: artistId,
          show_id: showId,
          display_date: '2023-04-19',
          is_soundboard: true,
          is_remaster: false,
          has_jamcharts: false,
          avg_rating: 4.5,
          num_reviews: 0,
          num_ratings: 0,
          avg_rating_weighted: 4.5,
          duration: 9000,
          upstream_identifier: 'phish2023-04-19',
          description: null,
          taper_notes: null,
          source: null,
          taper: null,
          transferrer: null,
          lineage: null,
          flac_type: 'NoFlac',
          review_count: 0,
          created_at: timestamp,
          updated_at: timestamp,
          imported_venue: null,
        },
      ],
      source_sets: [
        {
          id: setId,
          source_id: sourceId,
          artist_id: artistId,
          index: 0,
          is_encore: false,
          name: 'Set 1',
          created_at: timestamp,
          updated_at: timestamp,
        },
      ],
      tracks: [
        track(mp3Uuid, 1, { mp3_url: 'https://example.com/1.mp3' }),
        track(flacUuid, 2, { mp3_url: '', flac_url: 'https://example.com/2.flac' }),
        // The server sends an empty string or null for a missing file.
        track(silentUuid, 3, { mp3_url: '', flac_url: null, playable: false }),
      ],
      venues: [],
      songs: [],
    },
  } as unknown as CatalogResolveResponse;
}

describe('resolveCatalogBatch', () => {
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

  it('stores the playable tracks of a batch and reports a track without audio as unavailable', async () => {
    const api = {
      resolveCatalogReferences: vi.fn().mockResolvedValue({ data: mixedReply() }),
    } as unknown as RelistenApiClient;
    const applyAlso = vi.fn();

    const references = await resolveCatalogBatch(
      realm,
      api,
      [mp3Uuid, flacUuid, silentUuid, withdrawnUuid].map((uuid) => ({
        kind: 'track' as const,
        scheme: 'v4' as const,
        id: trackId(uuid),
      })),
      { applyAlso }
    );

    expect(realm.objectForPrimaryKey(SourceTrack, mp3Uuid)?.mp3Url).toBe(
      'https://example.com/1.mp3'
    );
    expect(realm.objectForPrimaryKey(SourceTrack, flacUuid)?.flacUrl).toBe(
      'https://example.com/2.flac'
    );
    expect(realm.objectForPrimaryKey(SourceTrack, silentUuid)).toBeNull();
    expect(realm.objectForPrimaryKey(SourceTrack, withdrawnUuid)).toBeNull();

    // Callers see the silent track as they see a withdrawn one, so playlists
    // mark it unavailable and Sonos treats it as gone.
    const answers = references?.map((ref) => [ref.availability, ref.target?.id ?? null]);
    expect(answers).toEqual([
      ['available', trackId(mp3Uuid)],
      ['available', trackId(flacUuid)],
      ['unavailable', null],
      ['unavailable', null],
    ]);
    expect(applyAlso).toHaveBeenCalledWith(references);
  });
});
