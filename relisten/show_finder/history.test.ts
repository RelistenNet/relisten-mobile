import { expect, it } from 'vitest';
import { remember, readHistory, type RecentSearch } from './history';
import type { FinderQuery } from '@/relisten/api/catalog/show_finder';

it('keeps the newest sort for each set of filters in existing history', () => {
  const songs = [{ key: 'tw', song_id: 'song_hf5bcx7b' }];
  const newest = { songs, sort: { by: 'longest_seconds', key: 'tw', direction: 'asc' } };
  const saved = [
    { query: newest, labels: {} },
    { query: { songs, years: { min: 1997 } }, labels: {} },
    { query: { songs, sort: { by: 'date' } }, labels: {} },
  ];
  const entries = readHistory(JSON.stringify(saved));
  expect(entries.map((entry) => entry.query)).toEqual([newest, saved[1].query]);
  expect(entries[0].lastUsedAt).toBeUndefined();
});

it('moves a re-sorted search to the top with its new song key and time', () => {
  const song_id = 'song_hf5bcx7b';
  const previous: RecentSearch[] = [
    { query: { city: 'Chicago' }, labels: {}, lastUsedAt: 200 },
    { query: { songs: [{ key: 'old', song_id }] }, labels: {}, lastUsedAt: 100 },
  ];
  const query: FinderQuery = {
    songs: [{ key: 'new', song_id }],
    sort: { by: 'song_plays_1y', key: 'new' },
  };
  const start = Date.now();
  const saved = readHistory(JSON.stringify(remember(previous, query, {})));
  expect(saved.map((entry) => entry.query)).toEqual([query, previous[0].query]);
  expect(saved[0].lastUsedAt).toBeGreaterThanOrEqual(start);
  expect(saved[1].lastUsedAt).toBe(200);
});

it('restores only the chosen labels and one copy of a shuffled search without replaying its seed', () => {
  const query: FinderQuery = {
    songs: [{ key: 'tw', song_id: 'song_hf5bcx7b' }],
    sort: { by: 'random' },
    seed: 'first',
  };
  const labels = { song_hf5bcx7b: 'Tweezer', other: 'Unused' };
  const first = remember([], query, labels);
  const repeated = remember(
    first,
    { sort: query.sort, songs: [{ key: 'new', song_id: 'song_hf5bcx7b' }], seed: 'second' },
    labels
  );
  const saved = readHistory(JSON.stringify(repeated));
  expect(saved).toHaveLength(1);
  expect(saved[0].labels).toEqual({ song_hf5bcx7b: 'Tweezer' });
  expect(saved[0].query.seed).toBeUndefined();
});

it('restores old searches without applying hidden date and tour filters', () => {
  const saved = [
    {
      query: {
        date_from: '1997-01-01',
        date_to: '1998-01-01',
        month: 7,
        tour_id: 'tour_old',
        years: { min: 1997 },
        city: 'Chicago',
      },
      labels: {},
    },
  ];
  const [entry] = readHistory(JSON.stringify(saved));
  expect(entry.query).toEqual({ years: { min: 1997 }, city: 'Chicago' });
});

it('reopens play sorts with annual counts and keeps the selected song and direction', () => {
  const songs = [{ key: 'tw', song_id: 'song_hf5bcx7b' }];
  const saved = [
    { query: { sort: { by: 'plays_30d' } }, labels: {} },
    { query: { songs, sort: { by: 'song_plays_30d', key: 'tw', direction: 'asc' } }, labels: {} },
  ];
  expect(readHistory(JSON.stringify(saved)).map((item) => item.query)).toEqual([
    { sort: { by: 'plays_1y' } },
    { songs, sort: { by: 'song_plays_1y', key: 'tw', direction: 'asc' } },
  ]);
});
