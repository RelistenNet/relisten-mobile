import type { MenuAction } from '../menus/native_menu_view';
import type { PersistedFilters } from '../../realm/models/route_filter_config';

// Realm stores the numeric values, independent of the menu labels.
export enum SortDirection {
  UNKNOWN = 0,
  Ascending,
  Descending,
}

export type SortChoice<K extends string> = {
  persistenceKey: K;
  sortDirection: SortDirection;
  title: string;
  image: MenuAction['image'];
};

export type BrowseOptions<K extends string> = {
  noun: string;
  searchPlaceholder: string;
  groups: readonly (readonly SortChoice<K>[])[];
};

export function selectedSort<K extends string>(
  groups: BrowseOptions<K>['groups'],
  saved: PersistedFilters<string> | undefined,
  fallback?: { persistenceKey: K; sortDirection?: SortDirection }
) {
  const choices = groups.flat();
  const match = choices.find(({ persistenceKey, sortDirection }) => {
    const preference = saved?.[persistenceKey];
    return preference?.active && preference.sortDirection === sortDirection;
  });
  // Older bars could reverse any sort. Only restore orders this menu offers.
  return (
    match ??
    choices.find(
      (choice) =>
        choice.persistenceKey === fallback?.persistenceKey &&
        choice.sortDirection === fallback.sortDirection
    ) ??
    choices[0]
  );
}

// FilteringProvider reverses the entire order for descending choices, including ties.
export function sortByScoreThenDate<T extends { uuid: string }>(
  date: (row: T) => string,
  score?: (row: T) => number
) {
  return (rows: T[]) =>
    rows.sort(
      (a, b) =>
        (score && score(a) - score(b)) ||
        date(a).localeCompare(date(b)) ||
        a.uuid.localeCompare(b.uuid)
    );
}

// Numeric menu choices run descending. Reverse their tie break here so the
// final list reads A to Z among equally ranked entries.
export function sortByName<T extends { uuid: string }>(
  name: (row: T) => string,
  score?: (row: T) => number
) {
  const byName = (a: T, b: T) => name(a).localeCompare(name(b)) || a.uuid.localeCompare(b.uuid);
  return (rows: T[]) => rows.sort(score ? (a, b) => score(a) - score(b) || byName(b, a) : byName);
}
