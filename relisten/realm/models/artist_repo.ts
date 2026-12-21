import { RelistenApiClient, RelistenApiResponseType } from '@/relisten/api/client';
import type { ArtistResource } from '@/relisten/api/catalog/resources';
import {
  NetworkBackedBehaviorFetchStrategy,
  NetworkBackedBehaviorOptions,
} from '@/relisten/realm/network_backed_behavior';
import { applyArtistList, applyResolvedEntities } from '@/relisten/realm/catalog_apply';
import { artistReference, type ArtistLookup } from '@/relisten/realm/catalog_artists';
import type { CatalogResolveResponse } from '@/relisten/api/catalog/resolve';
import { validateResolverResponse } from '@/relisten/api/catalog/resolve_validation';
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

  override get browseKey() {
    return `artists`;
  }

  upsert(_data: Realm.Results<Artist>, resources: ArtistResource[]) {
    this.recordLoad(resources.length);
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

/** One artist, fetched through the resolver when it isn't stored. */
class SingleArtistNetworkBackedBehavior extends NetworkBackedBehavior<
  Artist | null,
  CatalogResolveResponse['entities']
> {
  constructor(
    realm: Realm,
    private readonly lookup: ArtistLookup | undefined,
    private readonly includeDeleted: boolean,
    options?: NetworkBackedBehaviorOptions
  ) {
    super(realm, {
      fetchStrategy: NetworkBackedBehaviorFetchStrategy.NetworkOnlyIfLocalIsNotShowable,
      ...options,
    });
  }

  async fetchFromApi(api: RelistenApiClient) {
    if (!this.lookup) {
      return { type: RelistenApiResponseType.Offline };
    }

    const request = [artistReference(this.lookup)];
    const response = await api.resolveCatalogReferences(request);
    if (response.data) {
      validateResolverResponse(request, response.data);
    }

    return { ...response, data: response.data?.entities };
  }

  createLocalUpdatingResults(): ValueStream<Artist | null> {
    const lookup = this.lookup ?? { uuid: '__missing__' };
    const [field, value] = 'uuid' in lookup ? ['uuid', lookup.uuid] : ['slug', lookup.slug];
    const query = this.realm
      .objects(Artist)
      .filtered(
        this.includeDeleted ? `${field} == $0` : `${field} == $0 && deletedAt == nil`,
        value
      );
    return new SingleArtistValueStream(this.realm, query);
  }

  isLocalDataShowable(data: Artist | null) {
    return data !== null;
  }

  upsert(_data: Artist | null, entities: CatalogResolveResponse['entities']) {
    applyResolvedEntities(this.realm, entities);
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
  return useSingleArtist('uuid', artistUuid, options);
}

export function useArtistBySlug(
  artistSlug?: string,
  options?: NetworkBackedBehaviorOptions
): NetworkBackedResults<Artist | null> {
  return useSingleArtist('slug', artistSlug, options);
}

function useSingleArtist(
  field: 'uuid' | 'slug',
  value: string | undefined,
  options?: NetworkBackedBehaviorOptions
) {
  const realm = useRealm();
  const includeDeleted = useIncludesDeletedCatalog();
  const behavior = useMemo(() => {
    const lookup: ArtistLookup | undefined =
      value === undefined ? undefined : field === 'uuid' ? { uuid: value } : { slug: value };
    return new SingleArtistNetworkBackedBehavior(realm, lookup, includeDeleted, options);
  }, [field, value, includeDeleted, options, realm]);

  return useNetworkBackedBehavior(behavior);
}
