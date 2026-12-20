import { popularSortValue } from '@/relisten/realm/models/popularity';
import { Filter, SortDirection } from '@/relisten/components/filtering/filters';
import { Year } from '@/relisten/realm/models/year';
import {
  type BrowseOptions,
  sortByScoreThenDate,
} from '@/relisten/components/filtering/browse_sort';
import { dateChoices, descending } from '@/relisten/components/filtering/catalog_sorts';
import { nativeMenuIcons as icons } from '@/relisten/components/menus/native_menu_icons';
import { useLibraryYearCatalogUuids, useOfflineCatalogUuids } from '@/relisten/realm/root_services';
import { useMemo } from 'react';

export enum YearFilterKey {
  Library = 'library',
  PlayableOffline = 'playableOffline',
  Year = 'year',
  Popular = 'popular',
  Trending = 'trending',
  Shows = 'shows',
  Tapes = 'tapes',
  Search = 'search',
}

export const yearBrowse: BrowseOptions<YearFilterKey> = {
  noun: 'year',
  searchPlaceholder: 'Search years',
  groups: [
    dateChoices(YearFilterKey.Year),
    [
      descending(YearFilterKey.Popular, 'Popular', icons.popular),
      descending(YearFilterKey.Trending, 'Trending', icons.trending),
    ],
    [
      descending(YearFilterKey.Shows, 'Most shows', icons.show),
      descending(YearFilterKey.Tapes, 'Most tapes', icons.tapes),
    ],
  ],
};

const yearDate = (year: Year) => year.year;

export function useYearFilters(initiallyOffline: boolean): Filter<YearFilterKey, Year>[] {
  const libraryYears = useLibraryYearCatalogUuids();
  const offlineYears = useOfflineCatalogUuids('year');

  return useMemo(() => {
    return [
      {
        persistenceKey: YearFilterKey.Library,
        title: 'My Library',
        active: false,
        filter: (year) => libraryYears.has(year.uuid),
        isGlobal: true,
      },
      {
        persistenceKey: YearFilterKey.PlayableOffline,
        title: 'Offline',
        sessionOnly: true,
        active: initiallyOffline,
        filter: (year) => offlineYears.has(year.uuid),
      },
      {
        persistenceKey: YearFilterKey.Year,
        title: 'Date',
        sortDirection: SortDirection.Ascending,
        active: true,
        isNumeric: true,
        sort: sortByScoreThenDate(yearDate),
      },
      {
        persistenceKey: YearFilterKey.Popular,
        title: 'Popular',
        sortDirection: SortDirection.Descending,
        active: false,
        isNumeric: true,
        sort: sortByScoreThenDate(yearDate, (year) => popularSortValue(year.popularity)),
      },
      {
        persistenceKey: YearFilterKey.Trending,
        title: 'Trending',
        sortDirection: SortDirection.Descending,
        active: false,
        isNumeric: true,
        sort: sortByScoreThenDate(yearDate, (year) => year.popularity?.momentumScore ?? 0),
      },
      {
        persistenceKey: YearFilterKey.Shows,
        title: 'Shows',
        sortDirection: SortDirection.Descending,
        active: false,
        isNumeric: true,
        sort: sortByScoreThenDate(yearDate, (year) => year.showCount),
      },
      {
        persistenceKey: YearFilterKey.Tapes,
        title: 'Tapes',
        sortDirection: SortDirection.Descending,
        active: false,
        isNumeric: true,
        sort: sortByScoreThenDate(yearDate, (year) => year.sourceCount),
      },
      {
        persistenceKey: YearFilterKey.Search,
        title: 'Search',
        active: false,
        searchFilter: (year: Year, searchText: string) => {
          return year.year.indexOf(searchText) !== -1;
        },
      },
    ];
  }, [initiallyOffline, libraryYears, offlineYears]);
}
