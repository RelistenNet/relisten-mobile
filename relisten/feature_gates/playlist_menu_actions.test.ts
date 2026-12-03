import { describe, expect, it } from 'vitest';
import { withoutPlaylistActions } from '@/relisten/feature_gates/playlist_menu_actions';

const trackMenu = [
  { id: 'queue', title: '', subactions: [{ id: 'play-now', title: 'Play Now' }] },
  {
    id: 'playlists',
    title: '',
    subactions: [
      { id: 'add-to-playlist', title: 'Add to Playlist…' },
      { id: 'select', title: 'Select Tracks' },
    ],
  },
  {
    id: 'queue-row',
    title: '',
    subactions: [
      { id: 'play-next', title: 'Play Next' },
      { id: 'add-to-playlist', title: 'Add to Playlist…' },
    ],
  },
];

describe('withoutPlaylistActions', () => {
  it('removes playlist groups and items, and leaves everything else', () => {
    expect(withoutPlaylistActions(trackMenu, false)).toEqual([
      { id: 'queue', title: '', subactions: [{ id: 'play-now', title: 'Play Now' }] },
      { id: 'queue-row', title: '', subactions: [{ id: 'play-next', title: 'Play Next' }] },
    ]);
  });

  it('returns the menu unchanged when playlists are on', () => {
    expect(withoutPlaylistActions(trackMenu, true)).toBe(trackMenu);
  });
});
