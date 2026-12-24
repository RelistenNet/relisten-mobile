import { expect, it } from 'vitest';
import type { FinderItem } from '@/relisten/api/catalog/show_finder';
import response from './fixtures/response.json';
import { matchedFiles, matchingIds } from './files';

const item = response.items[0] as FinderItem;
const [song] = item.matched_songs;
const [first, last] = song.occurrences;

it('keeps both returns in recording order for Total and only the longer one for Longest', () => {
  const rows = [{ item, files: matchedFiles(item) }];
  expect([...matchingIds(rows)]).toEqual([first.track.id, last.track.id]);
  expect([...matchingIds(rows, 'longest')]).toEqual([last.track.id]);
});

it('selects a shared file only when a chosen rule needs it', () => {
  const shared = { ...last, shared_file: true };
  const other = {
    ...song,
    key: 'other',
    name: 'Other',
    occurrences: [{ ...shared, selected_by_default: false }],
  };
  const match = {
    ...item,
    matched_songs: [other, { ...song, occurrences: [first, shared, shared] }],
  };
  const files = matchedFiles(match);
  const rows = [{ item: match, files }];
  expect(files.map((f) => f.track.track_position)).toEqual([11, 16]);
  expect(files[1]).toMatchObject({ shared: true, names: ['Other', 'Tweezer'] });
  expect([...matchingIds(rows, new Set(['other']))]).toEqual([]);
  expect([...matchingIds(rows, new Set([song.key, 'other']))]).toEqual([
    first.track.id,
    last.track.id,
  ]);
});
