import { RelistenApiClient } from '@/relisten/api/client';
import type { ArtistResource } from '@/relisten/api/catalog/resources';
import {
  NetworkBackedBehaviorFetchStrategy,
  NetworkBackedBehaviorOptions,
} from '@/relisten/realm/network_backed_behavior';
import { applyArtistList } from '@/relisten/realm/catalog_apply';
import { useMemo } from 'react';
import Realm from 'realm';
import { useNetworkBackedBehavior } from '../network_backed_behavior_hooks';
import { NetworkBackedResults } from '../network_backed_results';
import { useQuery, useRealm } from '../schema';
import { Artist, ArtistFeaturedFlags } from './artist';

import { NetworkBackedBehavior } from '@/relisten/realm/network_backed_behavior';
import { useFavoriteCatalogUuids } from '@/relisten/realm/root_services';
import { RealmQueryValueStream, ValueStream } from '@/relisten/realm/value_streams';
import { useIncludesDeletedCatalog } from '@/relisten/util/routes';
import { filterForUser } from '../realm_filters';
import { Show } from './show';

export class ArtistsNetworkBackedBehavior extends NetworkBackedBehavior<
  Realm.Results<Artist>,
  ArtistResource[]
> {
  constructor(
    realm: Realm,
    private readonly localQuery: (realm: Realm) => Realm.Results<Artist>,
    options?: NetworkBackedBehaviorOptions
  ) {
    super(realm, options);
  }

  createLocalUpdatingResults() {
    return new RealmQueryValueStream(this.realm, this.localQuery(this.realm));
  }

  fetchFromApi(api: RelistenApiClient, force: boolean) {
    return api.artists({ force });
  }

  isLocalDataShowable(data: Realm.Results<Artist>) {
    return data.length > 0;
  }

  upsert(_data: Realm.Results<Artist>, resources: ArtistResource[]) {
    return applyArtistList(this.realm, resources);
  }
}

/**
 * Which stored artists a list shows:
 * - a set of UUIDs: featured artists plus those (the Artists tab passes favorites);
 * - `'browse'`: the artists the latest artist list returned;
 * - `'all'`: every stored artist.
 */
type ArtistListScope = ReadonlySet<string> | 'browse' | 'all';

export interface ArtistMetadataSummary {
  shows: number | undefined;
  sources: number | undefined;
}

export function artistsNetworkBackedBehavior(
  realm: Realm.Realm,
  availableOfflineOnly: boolean,
  includeDeleted: boolean,
  scope: ArtistListScope,
  options?: NetworkBackedBehaviorOptions
) {
  return new ArtistsNetworkBackedBehavior(
    realm,
    (realm) => {
      let catalogArtists = realm.objects<Artist>(Artist);
      if (!includeDeleted) {
        catalogArtists = catalogArtists.filtered('deletedAt == nil');
      }

      let q = filterForUser(catalogArtists, {
        isPlayableOffline: availableOfflineOnly ? availableOfflineOnly : null,
      });

      if (scope === 'browse') {
        q = q.filtered('inBrowseList == true');
      } else if (scope !== 'all') {
        q = q.filtered(`featured != ${ArtistFeaturedFlags.AutoCreated} OR uuid IN $0`, [...scope]);
      }

      return q;
    },
    options
  );
}

export function useArtists(options?: NetworkBackedBehaviorOptions) {
  const realm = useRealm();
  const includeDeleted = useIncludesDeletedCatalog();
  const favoriteArtistUuids = useFavoriteCatalogUuids('artist');

  const behavior = useMemo(() => {
    return artistsNetworkBackedBehavior(realm, false, includeDeleted, favoriteArtistUuids, options);
  }, [realm, options, includeDeleted, favoriteArtistUuids]);

  return useNetworkBackedBehavior(behavior);
}

export function useAllArtists(options?: NetworkBackedBehaviorOptions) {
  const realm = useRealm();

  const behavior = useMemo(() => {
    return artistsNetworkBackedBehavior(realm, false, false, 'browse', options);
  }, [realm, options]);

  return useNetworkBackedBehavior(behavior);
}

class SingleArtistValueStream extends ValueStream<Artist | null> {
  public currentValue: Artist | null;

  private readonly resultsStream: RealmQueryValueStream<Artist>;

  private readonly tearDownResultsListener: () => void;

  constructor(realm: Realm.Realm, query: Realm.Results<Artist>) {
    super();

    this.resultsStream = new RealmQueryValueStream(realm, query);
    this.currentValue = this.resolveCurrentArtist(this.resultsStream.currentValue);
    this.tearDownResultsListener = this.resultsStream.addListener((nextResults) => {
      this.currentValue = this.resolveCurrentArtist(nextResults);
      this.emitCurrentValue();
    });
  }

  override tearDown() {
    super.tearDown();
    this.tearDownResultsListener();
    this.resultsStream.tearDown();
  }

  private resolveCurrentArtist(results: Realm.Results<Artist>) {
    return results[0] ?? null;
  }
}

class ArtistBootstrapNetworkBackedBehavior extends NetworkBackedBehavior<
  Artist | null,
  ArtistResource[]
> {
  constructor(
    realm: Realm,
    private readonly localQueryFactory: (realm: Realm) => Realm.Results<Artist>,
    options?: NetworkBackedBehaviorOptions
  ) {
    super(realm, {
      fetchStrategy: NetworkBackedBehaviorFetchStrategy.NetworkOnlyIfLocalIsNotShowable,
      ...options,
    });
  }

  fetchFromApi(api: RelistenApiClient, force: boolean) {
    return api.artists({ force });
  }

  createLocalUpdatingResults(): ValueStream<Artist | null> {
    return new SingleArtistValueStream(this.realm, this.localQueryFactory(this.realm));
  }

  isLocalDataShowable(data: Artist | null) {
    return data !== null;
  }

  upsert(_data: Artist | null, resources: ArtistResource[]) {
    return applyArtistList(this.realm, resources);
  }
}

/**
 * Shows with at least one downloaded track, for My Library's Downloaded mode.
 * Deleted catalog rows stay so a downloaded copy of a dropped show still opens.
 */
export function useDownloadedShows(): Realm.Results<Show> {
  return useQuery(Show, (rows) => filterForUser(rows, { isPlayableOffline: true }), []);
}

export function useArtist(
  artistUuid?: string,
  options?: NetworkBackedBehaviorOptions
): NetworkBackedResults<Artist | null> {
  const memoOptions = useMemo(() => {
    return {
      fetchStrategy: NetworkBackedBehaviorFetchStrategy.NetworkOnlyIfLocalIsNotShowable,
      ...options,
    };
  }, [options]);
  const realm = useRealm();
  const includeDeleted = useIncludesDeletedCatalog();
  const behavior = useMemo(() => {
    return new ArtistBootstrapNetworkBackedBehavior(
      realm,
      (currentRealm) =>
        currentRealm
          .objects(Artist)
          .filtered(
            includeDeleted ? 'uuid == $0' : 'uuid == $0 && deletedAt == nil',
            artistUuid ?? '__missing__'
          ),
      memoOptions
    );
  }, [artistUuid, includeDeleted, memoOptions, realm]);

  return useNetworkBackedBehavior(behavior);
}

export function useArtistBySlug(
  artistSlug?: string,
  options?: NetworkBackedBehaviorOptions
): NetworkBackedResults<Artist | null> {
  const memoOptions = useMemo(() => {
    return {
      fetchStrategy: NetworkBackedBehaviorFetchStrategy.NetworkOnlyIfLocalIsNotShowable,
      ...options,
    };
  }, [options]);
  const realm = useRealm();
  const includeDeleted = useIncludesDeletedCatalog();
  const behavior = useMemo(() => {
    return new ArtistBootstrapNetworkBackedBehavior(
      realm,
      (currentRealm) =>
        currentRealm
          .objects(Artist)
          .filtered(
            includeDeleted ? 'slug == $0' : 'slug == $0 && deletedAt == nil',
            artistSlug ?? '__missing__'
          ),
      memoOptions
    );
  }, [artistSlug, includeDeleted, memoOptions, realm]);

  return useNetworkBackedBehavior(behavior);
}
