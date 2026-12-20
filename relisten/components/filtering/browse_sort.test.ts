import { describe, expect, it } from 'vitest';
import { chronological, selectedSort, SortDirection } from './browse_sort';

const { Ascending, Descending } = SortDirection;
const groups = [
  [
    { persistenceKey: 'date', sortDirection: Descending, title: 'Newest', image: undefined },
    { persistenceKey: 'date', sortDirection: Ascending, title: 'Oldest', image: undefined },
  ],
  [
    {
      persistenceKey: 'rating',
      sortDirection: Descending,
      title: 'Highest rated',
      image: undefined,
    },
  ],
];
describe('saved sort preferences', () => {
  it.each([
    ['date', Ascending, 'Oldest'],
    ['date', Descending, 'Newest'],
    ['rating', Descending, 'Highest rated'],
    ['rating', Ascending, 'Oldest'],
    ['removed', Descending, 'Oldest'],
  ] as const)('opens %s direction %i as %s', (key, direction, title) => {
    const saved = { [key]: { persistenceKey: key, active: true, sortDirection: direction } };
    expect(
      selectedSort(groups, saved, { persistenceKey: 'date', sortDirection: Ascending }).title
    ).toBe(title);
  });

  it('falls back to the route default even if a supported but inactive choice was saved', () => {
    const saved = {
      date: { persistenceKey: 'date', active: false, sortDirection: Descending },
      rating: { persistenceKey: 'rating', active: true, sortDirection: Ascending },
    };
    expect(
      selectedSort(groups, saved, { persistenceKey: 'rating', sortDirection: Descending }).title
    ).toBe('Highest rated');
  });
});

it('breaks score ties by date and same-date ties by identity, independent of input order', () => {
  const rows = [
    { uuid: 'c', date: '1974-08-06', score: 9 },
    { uuid: 'a', date: '1974-08-07', score: 9 },
    { uuid: 'b', date: '1974-08-06', score: 9 },
    { uuid: 'd', date: '1974-08-08', score: 8 },
  ];
  const order = chronological(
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
