import { describe, expect, it, vi } from 'vitest';
import { sortByScoreThenDate, selectedSort, SortDirection } from './browse_sort';
import { dateChoices, descending, nameChoices } from './catalog_sorts';

vi.mock('../menus/native_menu_icons', () => ({ nativeMenuIcons: {} }));

describe('saved sort preferences', () => {
  it.each([
    [1, 'A–Z'],
    [2, 'Z–A'],
  ] as const)('restores name direction %i as %s', (sortDirection, title) => {
    const name = { persistenceKey: 'name', sortDirection, active: true };
    expect(selectedSort([nameChoices('name')], { name }).title).toBe(title);
  });

  const topRated = descending('rating', 'Highest rated', undefined);
  const groups = [dateChoices('date'), [topRated]];
  const oldest = { persistenceKey: 'date', sortDirection: SortDirection.Ascending };

  // These are the direction codes already stored in Realm by the old buttons.
  it.each([
    ['date', 1, topRated, 'Oldest'],
    ['date', 2, oldest, 'Newest'],
    ['rating', 2, oldest, 'Highest rated'],
    ['rating', 1, oldest, 'Oldest'],
    ['removed', 2, topRated, 'Highest rated'],
  ] as const)(
    'opens %s direction %i with the right menu selection',
    (key, direction, fallback, title) => {
      const saved = { [key]: { persistenceKey: key, active: true, sortDirection: direction } };
      expect(selectedSort(groups, saved, fallback).title).toBe(title);
    }
  );

  it('falls back to the route default even if a supported but inactive choice was saved', () => {
    const saved = {
      date: { persistenceKey: 'date', active: false, sortDirection: SortDirection.Descending },
      rating: { persistenceKey: 'rating', active: true, sortDirection: SortDirection.Ascending },
    };
    expect(selectedSort(groups, saved, topRated).title).toBe('Highest rated');
  });
});

it('breaks score ties by date and same-date ties by identity, independent of input order', () => {
  const rows = [
    { uuid: 'c', date: '1974-08-06', score: 9 },
    { uuid: 'a', date: '1974-08-07', score: 9 },
    { uuid: 'b', date: '1974-08-06', score: 9 },
    { uuid: 'd', date: '1974-08-08', score: 8 },
  ];
  const order = sortByScoreThenDate(
    (row: (typeof rows)[number]) => row.date,
    (row) => row.score
  );
  for (const input of [rows.slice(), rows.slice().reverse()]) {
    expect(
      order(input)
        .reverse()
        .map((row) => row.uuid)
    ).toEqual(['a', 'c', 'b', 'd']);
  }
});
