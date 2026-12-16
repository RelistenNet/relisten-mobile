import Realm from 'realm';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GLOBAL_FILTER_KEY, RouteFilterConfig } from '@/relisten/realm/models/route_filter_config';

const config: Realm.Configuration = {
  path: '/tmp/relisten-route-filter-config-test.realm',
  schema: [RouteFilterConfig],
};

describe('RouteFilterConfig.save', () => {
  let realm: Realm;

  beforeEach(() => {
    Realm.deleteFile(config);
    realm = new Realm(config);
  });

  afterEach(() => realm.close());
  afterAll(() => Realm.deleteFile(config));

  it('keeps My Library active when a collection only saves its year sort', () => {
    const library = { persistenceKey: 'library', active: true, isGlobal: true };
    const shows = { persistenceKey: 'shows', active: true, sortDirection: 2 };

    realm.write(() => RouteFilterConfig.save(realm, 'artists/band/years', [library]));
    realm.write(() => RouteFilterConfig.save(realm, 'collections/tapes/years', [shows]));

    const global = realm.objectForPrimaryKey(RouteFilterConfig, GLOBAL_FILTER_KEY);
    expect(global?.filters().library?.active).toBe(true);
  });

  it('updates a row another tap created since the screen last rendered', () => {
    const byName = [{ persistenceKey: 'name', active: true, sortDirection: 1 }];
    const byPopular = [{ persistenceKey: 'popular', active: true, sortDirection: 2 }];

    realm.write(() => RouteFilterConfig.save(realm, 'artists/all', byName));
    realm.write(() => RouteFilterConfig.save(realm, 'artists/all', byPopular));

    expect(realm.objects(RouteFilterConfig)).toHaveLength(1);
    expect(realm.objectForPrimaryKey(RouteFilterConfig, 'artists/all')?.filters()).toEqual({
      popular: byPopular[0],
    });
  });
});
