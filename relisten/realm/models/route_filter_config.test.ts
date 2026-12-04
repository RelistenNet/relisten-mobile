import Realm from 'realm';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RouteFilterConfig } from '@/relisten/realm/models/route_filter_config';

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
