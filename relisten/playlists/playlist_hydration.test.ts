import Realm from 'realm';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('expo-file-system', () => ({
  Paths: { document: '/tmp', join: (...parts: string[]) => parts.join('/') },
}));
vi.mock('expo-crypto', () => ({
  getRandomValues: (bytes: Uint8Array<ArrayBuffer>) => globalThis.crypto.getRandomValues(bytes),
}));
vi.mock('expo-router', () => ({ useIsFocused: vi.fn() }));
vi.mock('@/relisten/api/context', () => ({ useRelistenApi: vi.fn() }));
vi.mock('@/relisten/realm/schema', () => ({ useRealm: vi.fn() }));
vi.mock('@/relisten/events', () => ({ sharedStatsigClient: () => ({ logEvent: vi.fn() }) }));
vi.mock('@/relisten/util/logging', () => ({
  log: { extend: () => ({ info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() }) },
}));

import type { RelistenApiClient } from '@/relisten/api/client';
import type { CatalogResolveResponse } from '@/relisten/api/catalog/resolve';
import { CATALOG_REALM_MODELS } from '@/relisten/realm/models/catalog';
import {
  PLAYLIST_REALM_MODELS,
  PlaylistTrackAvailability,
} from '@/relisten/realm/models/playlists/playlist';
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
import {
  RECHECK_AFTER_MS,
  resolvePlaylistTracks,
  staleTrackIds,
} from '@/relisten/playlists/playlist_hydration';

const config: Realm.Configuration = {
  path: '/tmp/relisten-playlist-hydration-test.realm',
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
    ...PLAYLIST_REALM_MODELS,
  ],
};

const trackId = 'track_0000000000000000000000000';

/** A resolver reply that answers `available` for the track and returns no entities. */
function availableReply(): CatalogResolveResponse {
  return {
    references: [
      {
        kind: 'track',
        id: trackId,
        scheme: 'v4',
        availability: 'available',
        target: { kind: 'track', id: trackId },
      },
    ],
    entities: {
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
    },
  } as unknown as CatalogResolveResponse;
}

describe('staleTrackIds', () => {
  it('re-checks tracks never checked or checked a day or more ago, and skips recent ones', () => {
    const now = Date.parse('2026-12-02T12:00:00Z');
    const checkedAt = new Map([
      ['recent', new Date(now - RECHECK_AFTER_MS + 60_000)],
      ['day-old', new Date(now - RECHECK_AFTER_MS)],
    ]);

    expect(staleTrackIds(['recent', 'day-old', 'never'], checkedAt, now)).toEqual([
      'day-old',
      'never',
    ]);
  });
});

describe('resolvePlaylistTracks', () => {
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

  it('records when an available track was checked and clears an old redirect', async () => {
    realm.write(() => {
      realm.create(PlaylistTrackAvailability, {
        trackId,
        status: 'redirected',
        redirectTrackId: 'track_1111111111111111111111111',
        checkedAt: new Date('2026-11-01T00:00:00Z'),
      });
    });
    const api = {
      resolveCatalogReferences: vi.fn().mockResolvedValue({ data: availableReply() }),
    } as unknown as RelistenApiClient;
    const before = Date.now();

    await resolvePlaylistTracks(realm, api, [trackId]);

    const record = realm.objectForPrimaryKey(PlaylistTrackAvailability, trackId)!;
    expect(record.status).toBe('available');
    expect(record.redirectTrackId ?? undefined).toBeUndefined();
    expect(record.checkedAt.getTime()).toBeGreaterThanOrEqual(before);
  });
});
