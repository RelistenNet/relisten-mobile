import { describe, expect, it } from 'vitest';
import { webRoute } from './web_route';

describe('Relisten web links', () => {
  it('matches the reported collection before the artist/year route', () => {
    expect(webRoute(['collections', 'aadam-jacobs'])).toEqual({
      kind: 'collection',
      slug: 'aadam-jacobs',
      artists: false,
    });
  });

  it('distinguishes a show detail page from a dated track link', () => {
    const show = { kind: 'show', slug: 'phish', date: '2024-12-31' };
    expect(webRoute(['artists', 'phish', 'shows', '2024-12-31'])).toEqual(show);
    expect(webRoute(['phish', '2024', '12', '31', 'ghost'])).toEqual({
      ...show,
      trackSlug: 'ghost',
    });
  });

  it.each([
    ['edit', true],
    ['preview', false],
  ] as const)('requests the correct editor mode for %s', (action, edit) => {
    const playlistId = 'playlist_01jq1htwqjecy9h1r001dc4zmk';
    expect(webRoute(['playlists', playlistId, action])).toEqual({
      kind: 'playlist',
      playlistId,
      edit,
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

  it('opens a month in its year', () => {
    expect(webRoute(['phish', '2024', '12'])).toEqual({
      kind: 'artist',
      slug: 'phish',
      year: '2024',
    });
  });
});
