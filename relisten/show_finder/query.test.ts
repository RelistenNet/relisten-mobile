import { it, expect } from 'vitest';
import { updateRule, minutes, validBounds } from './query';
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
