import Realm from 'realm';
import type { PersistedFilter } from '@/relisten/components/filtering/filters';

export const GLOBAL_FILTER_KEY = '__global__';

export type PersistedFilters<K extends string> = { [persistenceKey in K]?: PersistedFilter<K> };

export function serializeFilters<K extends string>(filters: ReadonlyArray<PersistedFilter<K>>) {
  const p: PersistedFilters<K> = {};

  for (const filter of filters) {
    p[filter.persistenceKey] = {
      persistenceKey: filter.persistenceKey,
      sortDirection: filter.sortDirection,
      active: filter.active,
    };
  }

  return JSON.stringify(p);
}

export class RouteFilterConfig extends Realm.Object<RouteFilterConfig> {
  static schema: Realm.ObjectSchema = {
    name: 'RouteFilterConfig',
    primaryKey: 'key',
    properties: {
      key: 'string',
      rawFilters: 'string',
    },
  };

  key!: string;
  rawFilters!: string;

  /**
   * Saves a route's filters, creating its row if needed. Call inside a write.
   * Looks the row up by key rather than trusting a rendered value: two taps can
   * both write before the screen re-renders, and the second must update the row
   * the first created.
   */
  static save<K extends string>(
    realm: Realm,
    key: string,
    filters: ReadonlyArray<PersistedFilter<K>>
  ) {
    const local = filters.filter((f) => !f.isGlobal);
    const global = filters.filter((f) => f.isGlobal);
    RouteFilterConfig.upsert(realm, key, local);
    // A screen without global controls cannot clear another screen's My Library selection.
    if (global.length > 0) {
      RouteFilterConfig.upsert(realm, GLOBAL_FILTER_KEY, global);
    }
  }

  private static upsert<K extends string>(
    realm: Realm,
    key: string,
    filters: ReadonlyArray<PersistedFilter<K>>
  ) {
    realm.create(
      RouteFilterConfig,
      { key, rawFilters: serializeFilters(filters) },
      Realm.UpdateMode.Modified
    );
  }

  private _filters: PersistedFilters<string> | undefined;
  filters(): PersistedFilters<string> {
    // if (!this._filters) {
    this._filters = JSON.parse(this.rawFilters) as PersistedFilters<string>;
    // }

    return this._filters;
  }

  setFilters<K extends string>(filters: ReadonlyArray<PersistedFilter<K>>) {
    this.rawFilters = serializeFilters(filters);
  }
}
