import { describe, expect, it, vi } from 'vitest';
import { CatalogTransport } from '@/relisten/api/catalog/transport';
import { RelistenApiClient } from '@/relisten/api/client';
import { decodeUuidCatalogId } from '@/relisten/api/catalog/identity';
import { catalogDestination } from './catalog_destination';

vi.mock('expo-crypto', () => ({ getRandomValues: vi.fn() }));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));

const artistId = 'artist_6aaf982021nrst0m68ew1djerc';
const artistUuid = decodeUuidCatalogId(artistId, 'artist');
const importedId = 'imported_song_76ghhefjz8ae0g7gz0vdy6tfp1';
const canonicalId = 'song_6jzyswm8';

function catalog(reply: unknown) {
  return new RelistenApiClient({
    transport: new CatalogTransport({
      apiBase: 'https://catalog.test/api',
      fetch: async () => Response.json(reply),
    }),
  });
}

describe('web catalog destinations', () => {
  it.each([canonicalId, null])(
    'opens the linked song or its setlist-only entry (canonical %s)',
    async (normalized_song_id) => {
      const api = catalog({
        references: [
          {
            kind: 'imported_song',
            scheme: 'v4',
            id: importedId,
            availability: 'available',
            target: { kind: 'imported_song', id: importedId },
          },
        ],
        entities: { imported_songs: [{ id: importedId, artist_id: artistId, normalized_song_id }] },
      });
      const result = await catalogDestination(api, {
        section: 'songs',
        artistUuid,
        slug: importedId,
      });
      expect(result.data).toEqual({
        pathname: '/relisten/tabs/(artists)/[artistUuid]/song/[songUuid]/',
        params: { artistUuid, songUuid: normalized_song_id ?? importedId },
      });
    }
  );

  it('opens a global imported venue under its performer', async () => {
    const id = 'imported_venue_76ghhefjz8ae0g7gz0vdy6tfp1';
    const api = catalog({
      references: [
        {
          kind: 'imported_venue',
          scheme: 'v4',
          id,
          availability: 'available',
          target: { kind: 'imported_venue', id },
        },
      ],
      entities: { imported_venues: [{ id, artist_id: artistId }] },
    });
    const result = await catalogDestination(api, { section: 'venues', slug: id });
    expect(result.data).toEqual({
      pathname: '/relisten/tabs/(artists)/[artistUuid]/venue/[venueUuid]/',
      params: { artistUuid, venueUuid: id },
    });
  });
});
