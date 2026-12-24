import { it, expect } from 'vitest';
import { updateRule, minutes, validBounds, unavailableSongs, showFilters } from './query';
import type { FinderQuery } from '@/relisten/api/catalog/show_finder';

it('keeps a sort on the second set until that precise rule is removed', () => {
  const song_id = 'song_hf5bcx7b';
  const query: FinderQuery = {
    songs: [
      { key: 'a', song_id, set: { number: 1 } },
      { key: 'b', song_id, set: { number: 2 } },
    ],
    sort: { by: 'longest_seconds', key: 'b' },
  };
  const second = updateRule(query, 'a');
  expect(second.sort).toEqual(query.sort);
  expect(second.songs).toEqual(query.songs?.slice(1));
  expect(updateRule(second, 'b').sort).toBeUndefined();
});
it('compares decimal minute inputs in seconds without turning a blank maximum into zero', () => {
  expect(minutes('12,5')).toBe(750);
  expect(minutes('')).toBeUndefined();
  expect(validBounds({ min: minutes('12.5'), max: minutes('12') }, 0)).toBe(false);
});

it('removing a jam filter resets its sort and preserves unrelated exclusions', () => {
  const q: FinderQuery = {
    long_jams: { min_songs: 2, min_seconds: 1200 },
    sort: { by: 'jam_count' },
    exclude_song_ids: ['song_a', 'song_b'],
  };
  const filters = showFilters(q, {});
  const cleared = filters.find((f) => f.key === 'long_jams')!.remove();
  expect(cleared).toEqual({ exclude_song_ids: q.exclude_song_ids });
  expect(filters.find((f) => f.key === 'song_b')!.remove()).toEqual({
    ...q,
    exclude_song_ids: ['song_a'],
  });
});

it('identifies unavailable segue and exclusion choices even when the named song still exists', () => {
  const q: FinderQuery = {
    songs: [{ key: 'tw', song_id: 'song_tw', segued_into: 'song_old' }],
    exclude_song_ids: ['song_retired'],
  };
  expect(unavailableSongs(q, [{ id: 'song_tw' }])).toEqual(['song_old', 'song_retired']);
});
