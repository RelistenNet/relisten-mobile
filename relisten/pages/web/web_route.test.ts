import { describe, expect, it } from 'vitest';
import { webRoute } from './web_route';

describe('Relisten web links', () => {
  it('opens collection performers without reading the collection as an artist', () => {
    expect(webRoute(['collections', 'aadam-jacobs', 'artists'])).toEqual({
      kind: 'collection',
      slug: 'aadam-jacobs',
      artists: true,
    });
  });

  it('opens artist shortcuts under both the old and current web paths', () => {
    const songs = { kind: 'artist', slug: 'phish', section: 'songs' };
    expect(webRoute(['artists', 'phish', 'songs'])).toEqual(songs);
    expect(webRoute(['phish', 'songs'])).toEqual(songs);
  });

  it('distinguishes a show detail page from a dated track link with playback parameters', () => {
    const show = { kind: 'show', slug: 'phish', date: '2024-12-31' };
    expect(webRoute(['artists', 'phish', 'shows', '2024-12-31'])).toEqual(show);
    expect(webRoute(['phish', '2024', '12', '31', 'ghost'])).toEqual({
      ...show,
      trackSlug: 'ghost',
    });
  });

  it('follows the web redirect from recently played to Live', () => {
    expect(webRoute(['recently-played'])).toEqual({
      kind: 'tab',
      href: '/relisten/tabs/(explore)/live',
    });
  });

  it('opens the editor only for an explicit edit link', () => {
    const playlistId = 'playlist_01jq1htwqjecy9h1r001dc4zmk';
    expect(webRoute(['playlists', playlistId, 'edit'])).toEqual({
      kind: 'playlist',
      playlistId,
      edit: true,
    });
    expect(webRoute(['playlists', playlistId, 'preview'])).toEqual({
      kind: 'playlist',
      playlistId,
      edit: false,
    });
  });

  it('keeps the artist context on venue links', () => {
    expect(webRoute(['venues', 'red-rocks'])).toEqual({ kind: 'venue', slug: 'red-rocks' });
    expect(webRoute(['artists', 'phish', 'venues', 'red-rocks'])).toEqual({
      kind: 'artist',
      slug: 'phish',
      section: 'venues',
      detail: 'red-rocks',
    });
  });

  it('opens the blog index in Relisten and leaves articles to the browser', () => {
    expect(webRoute(['blog'])).toEqual({ kind: 'tab', href: '/relisten/tabs/(relisten)/blog' });
    expect(webRoute(['blog', 'introducing-relisten-v7'])).toEqual({ kind: 'web' });
  });

  it.each(['playlists/abc/edit', 'unknown/path/with/many/segments'])(
    'offers the browser for /%s instead of attempting a catalog lookup',
    (path) => {
      expect(webRoute(path.split('/'))).toEqual({ kind: 'web' });
    }
  );

  it('opens a month in its year and embedded shows on the same date', () => {
    expect(webRoute(['phish', '2024', '12'])).toEqual({
      kind: 'artist',
      slug: 'phish',
      year: '2024',
    });
    expect(webRoute(['embed', 'phish', '2024', '12', '31'])).toEqual({
      kind: 'show',
      slug: 'phish',
      date: '2024-12-31',
    });
  });
});
