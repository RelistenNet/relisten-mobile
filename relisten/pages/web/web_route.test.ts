import { describe, expect, it } from 'vitest';
import { webRoute } from './web_route';

describe('Relisten web links', () => {
  it('opens collection performers without reading the collection as an artist', () => {
    expect(webRoute(['collections', 'aadam-jacobs', 'artists'], false)).toEqual({
      kind: 'collection',
      slug: 'aadam-jacobs',
      artists: true,
    });
  });

  it('opens artist shortcuts under both the old and current web paths', () => {
    const songs = { kind: 'artist', slug: 'phish', section: 'songs' };
    expect(webRoute(['artists', 'phish', 'songs'], false)).toEqual(songs);
    expect(webRoute(['phish', 'songs'], false)).toEqual(songs);
  });

  it('distinguishes a show detail page from a dated track link with playback parameters', () => {
    const show = { kind: 'show', slug: 'phish', date: '2024-12-31' };
    expect(webRoute(['artists', 'phish', 'shows', '2024-12-31'], false)).toEqual(show);
    expect(webRoute(['phish', '2024', '12', '31', 'ghost'], true)).toEqual({
      ...show,
      trackSlug: 'ghost',
    });
  });

  it('follows the web redirect from recently played to Live', () => {
    expect(webRoute(['recently-played'], false)).toEqual({
      kind: 'tab',
      href: '/relisten/tabs/(explore)/live',
    });
  });

  it.each([
    'venues/red-rocks',
    'artists/phish/songs/ghost',
    'playlists/new',
    'playlists/abc/edit',
    'blog/post',
    'phish/2024/12',
    'unknown/path/with/many/segments',
  ])('offers the browser for /%s instead of attempting a catalog lookup', (path) => {
    expect(webRoute(path.split('/'), false)).toEqual({ kind: 'web' });
  });

  it('keeps a filtered search on the web when native search would lose the query', () => {
    expect(webRoute(['search'], true)).toEqual({ kind: 'web' });
    expect(webRoute(['search'], false)).toMatchObject({ kind: 'tab' });
  });
});
