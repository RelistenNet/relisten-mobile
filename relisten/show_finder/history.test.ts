import { expect, it } from 'vitest';
import { remember, readHistory } from './history';
import type { FinderQuery } from '@/relisten/api/catalog/show_finder';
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

it('restores old searches without silently restricting results to a tour', () => {
  const saved = [{ query: { month: 7, tour_id: 'tour_old', city: 'Chicago' }, labels: {} }];
  const [entry] = readHistory(JSON.stringify(saved));
  expect(entry.query).toEqual({ month: 7, city: 'Chicago' });
});
