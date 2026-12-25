import { expect, it } from 'vitest';
import { playlistCardHref } from './playlist_navigation';

it('opens saved playlists directly in the current tab, even when the card has a public code', () => {
  const localIds = new Set(['playlist_saved']);
  expect(playlistCardHref('(explore)', localIds, 'playlist_saved', 'abc')).toEqual({
    pathname: '/relisten/tabs/(explore)/playlists/[playlistId]',
    params: { playlistId: 'playlist_saved' },
  });
  expect(playlistCardHref('(explore)', localIds, 'playlist_other', 'def')).toEqual({
    pathname: '/relisten/tabs/(explore)/playlists/shared/[publicCode]',
    params: { publicCode: 'def' },
  });
  expect(playlistCardHref('(search)', localIds, 'playlist_private')).toBeUndefined();
});
