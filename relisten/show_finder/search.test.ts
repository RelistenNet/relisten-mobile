import { describe, expect, it, vi } from 'vitest';
import { CatalogTransport, CatalogProtocolError } from '../api/catalog/transport';
import { searchShows, type FinderQuery } from '../api/catalog/show_finder';
import request from './fixtures/request.json';
import response from './fixtures/response.json';

vi.mock('expo-crypto', () => ({}));
const artist = 'ca53d281-0041-ae33-a050-c87702d93b0c';
describe('Show Finder over HTTP', () => {
  it('uses the artist path and carries the same rules to the next page', async () => {
    const api = new CatalogTransport({
      apiBase: 'https://example.org/api',
      fetch: async (url, init) => {
        expect(url).toBe(
          'https://example.org/api/v4/artists/' + response.items[0].show.artist_id + '/shows/search'
        );
        expect(init?.method).toBe('POST');
        expect(JSON.parse(String(init?.body))).toEqual({
          ...request,
          cursor: 'page2',
        });
        return Response.json(response);
      },
    });
    const page = await searchShows(
      api,
      artist,
      request as FinderQuery,
      new AbortController().signal,
      'page2'
    );
    expect(page.items[0].matched_songs[0].occurrences.map((o) => o.track.duration)).toEqual([
      377, 441,
    ]);
  });
  it('rejects a page belonging to a different artist before hydration', async () => {
    const api = new CatalogTransport({
      apiBase: 'https://example.org/api',
      fetch: async () => Response.json(response),
    });
    await expect(
      searchShows(api, artist.replace('ca5', 'aa5'), {}, new AbortController().signal)
    ).rejects.toThrow(CatalogProtocolError);
  });
  it('leaves a throttled POST for explicit retry', async () => {
    const fetch = vi.fn(
      async () => new Response('', { status: 429, headers: { 'Retry-After': '12' } })
    );
    const api = new CatalogTransport({
      apiBase: 'https://example.org/api',
      fetch,
    });
    await expect(searchShows(api, artist, {}, new AbortController().signal)).rejects.toMatchObject({
      status: 429,
      retryAfterMs: 12000,
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
