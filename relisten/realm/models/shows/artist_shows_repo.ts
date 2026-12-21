import { RelistenApiClient, RelistenApiResponseType } from '@/relisten/api/client';
import { ShowSummaryResource as ApiShow } from '@/relisten/api/catalog/resources';
import { applyArtistShows } from '@/relisten/realm/catalog_apply';
import { Show } from '@/relisten/realm/models/show';
import {
  NetworkBackedBehavior,
  NetworkBackedBehaviorOptions,
} from '@/relisten/realm/network_backed_behavior';
import { useNetworkBackedBehavior } from '@/relisten/realm/network_backed_behavior_hooks';
import { useRealm } from '@/relisten/realm/schema';
import { RealmQueryValueStream } from '@/relisten/realm/value_streams';
import { useIncludesDeletedCatalog } from '@/relisten/util/routes';
import { useMemo } from 'react';
import Realm from 'realm';

/**
 * All of one artist's shows, for the compact artist page. The page opens only
 * for a stored artist, so unlike show feeds this needs no artist lookup.
 */
export class ArtistShowsNetworkBackedBehavior extends NetworkBackedBehavior<
  Realm.Results<Show>,
  ApiShow[]
> {
  constructor(
    realm: Realm.Realm,
    private readonly artistUuid: string,
    private readonly includeDeleted: boolean,
    options?: NetworkBackedBehaviorOptions
  ) {
    super(realm, options);
  }

  fetchFromApi(api: RelistenApiClient, force: boolean) {
    if (!this.artistUuid) {
      return Promise.resolve({ type: RelistenApiResponseType.Offline });
    }

    return api.artistShows(this.artistUuid, { force });
  }

  createLocalUpdatingResults(): RealmQueryValueStream<Show> {
    const predicate = this.includeDeleted
      ? 'artistUuid == $0'
      : 'artistUuid == $0 && deletedAt == nil';
    return new RealmQueryValueStream<Show>(
      this.realm,
      this.realm.objects(Show).filtered(predicate, this.artistUuid).sorted('date')
    );
  }

  isLocalDataShowable(localData: Realm.Results<Show>): boolean {
    return localData.length > 0;
  }

  override get browseKey() {
    return `shows:${this.artistUuid}`;
  }

  upsert(_localData: Realm.Results<Show>, apiData: ApiShow[]): void {
    this.recordLoad(apiData.length);
    applyArtistShows(this.realm, this.artistUuid, apiData);
  }
}

export function useArtistShows(artistUuid: string) {
  const realm = useRealm();
  const includeDeleted = useIncludesDeletedCatalog();
  const behavior = useMemo(
    () => new ArtistShowsNetworkBackedBehavior(realm, artistUuid, includeDeleted),
    [artistUuid, includeDeleted, realm]
  );

  return useNetworkBackedBehavior(behavior);
}
