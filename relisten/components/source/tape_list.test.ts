import { expect, it } from 'vitest';
import { tapeList } from './tape_list';

const sources = [
  { uuid: 'a', avgRating: 8, reviewCount: 15, duration: 7200, updatedAt: new Date(2) },
  { uuid: 'b', avgRating: 9, reviewCount: 12, duration: 9000, updatedAt: new Date(1) },
  { uuid: 'c', avgRating: 9, reviewCount: 20, duration: 10000, updatedAt: new Date(4) },
  { uuid: 'd', avgRating: 0, reviewCount: 0, duration: undefined, updatedAt: new Date(3) },
].map((row) => ({ ...row, links: () => [], isSoundboard: true, upstreamIdentifier: row.uuid }));
const recordings = [
  { sourceUuid: 'a', type: 'Matrix' },
  { sourceUuid: 'b', type: 'SBD', equipment: 'Schoeps MK4' },
  { sourceUuid: 'c', type: 'Matrix', equipment: 'Schoeps MK4' },
  { sourceUuid: 'd', type: 'unknown' },
] as const;

it('counts types across the whole show while sorting just the chosen tapes', () => {
  const list = tapeList(sources, recordings, 'Rating', 'MATRIX');
  expect(list.chips.map((chip) => chip.label)).toEqual([
    'All 4',
    'Soundboard 1',
    'Matrix 2',
    'Other 1',
  ]);
  expect(list.visible.map((row) => row.uuid)).toEqual(['c', 'a']);
});

it('searches the equipment within the selected type and ignores case and surrounding spaces', () => {
  const list = tapeList(sources, recordings, 'Rating', 'MATRIX', { search: ' schoeps ' });
  expect(list.visible.map((row) => row.uuid)).toEqual(['c']);
});

it.each([
  ['Rating', 'bcad'],
  ['Most reviews', 'cabd'],
  ['Recently updated', 'cdab'],
  ['Longest', 'cbad'],
] as const)('sorts by %s without changing the recommended order', (sort, expected) => {
  const order = (rows: typeof sources) => rows.map((s) => s.uuid).join('');
  expect(order(tapeList(sources, recordings, sort, 'All').visible)).toBe(expected);
  expect(order(tapeList(sources, recordings, 'Recommended', 'All').visible)).toBe('abcd');
});

it('shows search and sort before the individual tapes arrive', () => {
  expect(tapeList([], [], 'Recommended', 'All', { tapeCount: 4 })).toMatchObject({
    showSort: true,
    chips: [],
  });
});

it('hides unavailable controls and restores all tapes if a refresh removes the selected type', () => {
  expect(tapeList(sources.slice(0, 3), recordings, 'Rating', 'MATRIX')).toMatchObject({
    showSort: false,
    chips: [],
    visible: sources.slice(0, 3),
  });
  expect(tapeList(sources, [], 'Recommended', 'MATRIX')).toMatchObject({
    showSort: true,
    chips: [],
    visible: sources,
  });
});

it('combines type, Offline and Favorites on the same tape and keeps the full type counts', () => {
  const offline = new Set(['a', 'b', 'c']);
  const favorites = new Set(['b', 'c']);
  const list = tapeList(sources, recordings, 'Recommended', 'MATRIX', { offline, favorites });
  expect(list.visible.map((s) => s.uuid)).toEqual(['c']);
  expect(list.chips.find((chip) => chip.key === 'MATRIX')?.label).toBe('Matrix 2');
  offline.delete('c');
  expect(
    tapeList(sources, recordings, 'Recommended', 'MATRIX', { offline, favorites }).visible
  ).toEqual([]);
});
