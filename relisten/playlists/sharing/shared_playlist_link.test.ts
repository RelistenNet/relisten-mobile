import { describe, expect, it, vi } from 'vitest';
import { playlistMoment, playlistMomentUrl, sharedPlaylistRoute } from './shared_playlist_link';

vi.mock('expo-crypto', () => ({
  getRandomValues: (bytes: Uint8Array<ArrayBuffer>) => globalThis.crypto.getRandomValues(bytes),
}));

const code = '0123456789abcdef0123456789abcdef';
const route = `/relisten/tabs/(myLibrary)/playlists/shared/${code}`;
const body = '0123456789abcdefghjkmnpqrs';
const entry = `playlist_entry_${body}`;

describe('shared playlist links', () => {
  it('opens a playlist link given as a full URL or a path', () => {
    expect(sharedPlaylistRoute(`https://relisten.net/playlists/${code}`)).toBe(route);
    expect(sharedPlaylistRoute(`https://www.relisten.net/playlists/${code}/?ref=share`)).toBe(
      route
    );
    expect(sharedPlaylistRoute(`/playlists/${code}`)).toBe(route);
  });

  it('leaves other links alone', () => {
    expect(sharedPlaylistRoute('/grateful-dead/1977/05/08')).toBeNull();
    expect(sharedPlaylistRoute('/playlists/not-a-code')).toBeNull();
    expect(sharedPlaylistRoute(`https://example.com/playlists/${code}`)).toBeNull();
  });

  it('keeps a moment in the playlist and drops the rest of the query', () => {
    expect(sharedPlaylistRoute(`/playlists/${code}?entry=${body}&t=12m34s&ref=share`)).toBe(
      `${route}?entry=${body}&t=12m34s`
    );
    // relisten.net writes the entry bare; the full ID works too.
    expect(sharedPlaylistRoute(`https://relisten.net/playlists/${code}?entry=${entry}`)).toBe(
      `${route}?entry=${body}`
    );
  });

  it('opens the playlist alone when the moment is malformed', () => {
    expect(sharedPlaylistRoute(`/playlists/${code}?entry=nope&t=1m`)).toBe(route);
    expect(sharedPlaylistRoute(`/playlists/${code}?entry=${body}&t=soon`)).toBe(
      `${route}?entry=${body}`
    );
  });

  it('writes moment links that open the same moment', () => {
    const url = playlistMomentUrl(code, { entry, t: '1h2m3s' });
    expect(url).toBe(`https://relisten.net/playlists/${code}?entry=${body}&t=1h2m3s`);
    expect(sharedPlaylistRoute(url)).toBe(`${route}?entry=${body}&t=1h2m3s`);
    expect(playlistMomentUrl(code, { entry })).toBe(
      `https://relisten.net/playlists/${code}?entry=${body}`
    );
  });

  it('reads a moment with or without the entry prefix', () => {
    expect(playlistMoment({ entry: body, t: '90' })).toEqual({ entry, t: '90' });
    expect(playlistMoment({ entry })).toEqual({ entry });
    expect(playlistMoment({ entry: 'playlist_entry_short' })).toBeUndefined();
  });
});
