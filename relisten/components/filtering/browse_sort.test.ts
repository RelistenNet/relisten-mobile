import { describe, expect, it } from 'vitest';
import { selectedSort, SortDirection } from './browse_sort';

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
