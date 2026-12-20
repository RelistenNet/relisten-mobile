import { GLOBAL_FILTER_KEY, RouteFilterConfig } from '@/relisten/realm/models/route_filter_config';
import { useObject, useRealm } from '@/relisten/realm/schema';
import React, { PropsWithChildren, useCallback, useContext, useMemo, useState } from 'react';
import Realm from 'realm';
import type { RelistenObject } from '../../realm/relisten_object';

import { type BrowseOptions, type SortChoice, selectedSort, SortDirection } from './browse_sort';

export { SortDirection };

export interface PersistedFilter<K extends string> {
  persistenceKey: K;
  active: boolean;
  sortDirection?: SortDirection;
  isGlobal?: boolean;
}

export interface Filter<K extends string, T> extends PersistedFilter<K> {
  isNumeric?: boolean;
  title: string;

  sessionOnly?: boolean;
  sort?(data: T[]): void;
  filter?(data: T, active: ReadonlySet<K>): boolean;
  searchFilter?(data: T, searchText: string): boolean;

  realmFilter?(data: Realm.Results<T>): Realm.Results<T>;
}

export interface FilterControl<K extends string> extends PersistedFilter<K> {
  isNumeric?: boolean;
  title: string;
  hasSearchFilter?: boolean;
}

export interface FilteringOptions<K extends string> {
  persistence?: { key: string };
  default?: { persistenceKey: K; active: boolean; sortDirection?: SortDirection };
}

export interface FilteringContextProps<K extends string, T extends RelistenObject> {
  filters: ReadonlyArray<FilterControl<K>>;
  browse?: BrowseOptions<K>;
  sort?: SortChoice<K>;
  onFilterButtonPress(filter: FilterControl<K> | SortChoice<K>): void;
  filter(allData: ReadonlyArray<T>, textFilter?: string): ReadonlyArray<T>;
  onSearchTextChanged(text?: string): void;
  clearFilters(): void;
  searchText?: string;
}

export const FilteringContext = React.createContext<
  FilteringContextProps<string, RelistenObject> | undefined
>(undefined);

export const FilteringProvider = <K extends string, T extends RelistenObject>({
  children,
  filters,
  options,
  browse,
}: PropsWithChildren<{
  filters: ReadonlyArray<Filter<K, T>>;
  options?: FilteringOptions<K>;
  browse?: BrowseOptions<K>;
}>) => {
  const realm = useRealm();
  const [textFilter, setTextFilter] = useState<string | undefined>(undefined);

  const [sessionFilters, setSessionFilters] = useState(
    () => new Set(filters.filter((f) => f.sessionOnly && f.active).map((f) => f.persistenceKey))
  );
  const filterPersistenceKey = options?.persistence?.key;
  const defaultFilter = options?.default ?? filters.find((f) => f.sort && f.active);

  const routeFilterConfig = useObject(RouteFilterConfig, filterPersistenceKey || '__no_object__');
  const globalFilterConfig = useObject(RouteFilterConfig, GLOBAL_FILTER_KEY);

  const routePersistedFilters = routeFilterConfig ? routeFilterConfig.filters() : undefined;
  const globalPersistedFilters = globalFilterConfig ? globalFilterConfig.filters() : undefined;

  const sort = browse && selectedSort(browse.groups, routePersistedFilters, defaultFilter);

  const preparedFilters = useMemo(
    () =>
      filters.map((f) => {
        if (f.sessionOnly) return { ...f, active: sessionFilters.has(f.persistenceKey) };
        if (sort && f.sort) {
          const active = sort.persistenceKey === f.persistenceKey;
          return { ...f, active, sortDirection: active ? sort.sortDirection : f.sortDirection };
        }
        const saved =
          f.isGlobal && globalPersistedFilters
            ? globalPersistedFilters[f.persistenceKey]
            : routePersistedFilters?.[f.persistenceKey];
        if (saved) return { ...f, active: saved.active, sortDirection: saved.sortDirection };
        if (!defaultFilter) return f;
        return defaultFilter.persistenceKey === f.persistenceKey
          ? { ...f, ...defaultFilter }
          : { ...f, active: false };
      }),
    [defaultFilter, filters, globalPersistedFilters, routePersistedFilters, sessionFilters, sort]
  );

  const active = useMemo(
    () => new Set(preparedFilters.filter((f) => f.active).map((f) => f.persistenceKey)),
    [preparedFilters]
  );

  const filter = useCallback(
    (allData: ReadonlyArray<T>, textFilter?: string) => {
      const filteredData: T[] = [];

      for (const row of allData) {
        let allowed = true;

        for (const filter of preparedFilters) {
          if (filter.active && filter.filter && !filter.filter(row, active)) {
            allowed = false;
            break;
          } else if (filter.searchFilter && textFilter && !filter.searchFilter(row, textFilter)) {
            allowed = false;
            break;
          }
        }

        if (allowed) {
          filteredData.push(row);
        }
      }

      for (const filter of preparedFilters) {
        if (filter.active && filter.sort) {
          filter.sort(filteredData);

          if (filter.sortDirection === SortDirection.Descending) {
            filteredData.reverse();
          }

          break;
        }
      }

      return filteredData;
    },
    [active, preparedFilters]
  );

  const save = useCallback(
    (next: Filter<K, T>[]) => {
      if (!filterPersistenceKey) return;
      realm.write(() =>
        RouteFilterConfig.save(
          realm,
          filterPersistenceKey,
          next.filter((f) => !f.sessionOnly)
        )
      );
    },
    [filterPersistenceKey, realm]
  );

  const onFilterButtonPress = useCallback(
    (choice: FilterControl<K> | SortChoice<K>) => {
      const key = choice.persistenceKey;
      const current = preparedFilters.find((f) => f.persistenceKey === key);
      if (!current) return;
      if (current.sessionOnly) {
        setSessionFilters((previous) => {
          const next = new Set(previous);
          if (!next.delete(key)) next.add(key);
          return next;
        });
        return;
      }
      save(
        preparedFilters.map((f) => {
          if (f.persistenceKey !== key) {
            return current.sort && f.sort ? { ...f, active: false } : f;
          }
          if (!f.sort) return { ...f, active: !f.active };
          // Legacy sort buttons reverse on a second press. Menu choices are explicit.
          let direction = choice.sortDirection;
          if (!browse && f.active) {
            direction =
              f.sortDirection === SortDirection.Ascending
                ? SortDirection.Descending
                : SortDirection.Ascending;
          }
          return { ...f, active: true, sortDirection: direction };
        })
      );
    },
    [browse, preparedFilters, save]
  );

  const clearFilters = useCallback(() => {
    setTextFilter('');
    setSessionFilters(new Set());
    save(preparedFilters.map((f) => (f.sort ? f : { ...f, active: false })));
  }, [preparedFilters, save]);

  const filterControls = useMemo<ReadonlyArray<FilterControl<K>>>(() => {
    return preparedFilters.map((f) => ({
      persistenceKey: f.persistenceKey,
      active: f.active,
      sortDirection: f.sortDirection,
      isGlobal: f.isGlobal,
      isNumeric: f.isNumeric,
      title: f.title,
      hasSearchFilter: !!f.searchFilter,
    }));
  }, [preparedFilters]);

  const contextValue = useMemo(
    () => ({
      filters: filterControls,
      browse,
      sort,
      onFilterButtonPress,
      filter,
      clearFilters,
      onSearchTextChanged: setTextFilter,
      searchText: textFilter,
    }),
    [browse, sort, clearFilters, filter, filterControls, onFilterButtonPress, textFilter]
  );
  const typedContextValue = contextValue as FilteringContextProps<string, RelistenObject> &
    FilteringContextProps<K, T>;

  return (
    <FilteringContext.Provider value={typedContextValue}>{children}</FilteringContext.Provider>
  );
};

export function searchForSubstring(haystack: string | undefined, lowercaseNeedle: string): boolean {
  if (!haystack) {
    return false;
  }

  return haystack.toLowerCase().indexOf(lowercaseNeedle) > -1;
}

export const useFilters = <K extends string, T extends RelistenObject>(): FilteringContextProps<
  K,
  T
> => {
  const context = useContext(FilteringContext);

  if (context === undefined) {
    throw new Error('useFilters must be used within a FilteringProvider');
  }

  return context as FilteringContextProps<string, RelistenObject> & FilteringContextProps<K, T>;
};
