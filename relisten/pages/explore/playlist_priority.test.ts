import { describe, expect, it } from 'vitest';
import { prioritizePlaylists } from './playlist_priority';

const playlists = [
  { name: 'GD jams', artist: 'gd' },
  { name: 'Goose deep cuts', artist: 'goose' },
  { name: 'Fall 97', artist: 'phish' },
  { name: 'Untitled', artist: undefined },
  { name: 'Mount Rushmore', artist: 'phish' },
];
const topArtist = (playlist: (typeof playlists)[number]) => playlist.artist;
const names = (rows: typeof playlists) => rows.map((row) => row.name);

describe('Explore playlist priority', () => {
  it('puts the listener’s artists first and keeps play order within each group', () => {
    const ranked = prioritizePlaylists(playlists, new Set(['phish']), topArtist, 5);

    expect(names(ranked)).toEqual([
      'Fall 97',
      'Mount Rushmore',
      'GD jams',
      'Goose deep cuts',
      'Untitled',
    ]);
  });

  it('reorders before taking the limit', () => {
    const ranked = prioritizePlaylists(playlists, new Set(['phish']), topArtist, 2);

    expect(names(ranked)).toEqual(['Fall 97', 'Mount Rushmore']);
  });

  it('keeps the server order for a listener with no history', () => {
    const ranked = prioritizePlaylists(playlists, new Set(), topArtist, 3);

    expect(names(ranked)).toEqual(['GD jams', 'Goose deep cuts', 'Fall 97']);
  });
});
