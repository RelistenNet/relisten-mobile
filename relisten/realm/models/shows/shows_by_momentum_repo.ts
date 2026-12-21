import {
  RelistenApiClient,
  RelistenApiResponse,
  RelistenApiResponseType,
} from '@/relisten/api/client';
import { ShowSummaryResource as ApiShow } from '@/relisten/api/catalog/resources';
import { applyShowSummaries } from '@/relisten/realm/catalog_apply';
import { MomentumFeed } from '@/relisten/realm/models/catalog';
import { Show, SHOW_LIST_KEY_PATHS } from '@/relisten/realm/models/show';
import { ShowsWithVenueNetworkBackedBehavior } from '@/relisten/realm/models/shows/show_with_venues_behavior';
import { useNetworkBackedBehavior } from '@/relisten/realm/network_backed_behavior_hooks';
import { useRealm } from '@/relisten/realm/schema';
import { RealmProjectionValueStream } from '@/relisten/realm/value_streams';
import { useMemo } from 'react';
import Realm from 'realm';

export class ShowsByMomentumNetworkBackedBehavior extends ShowsWithVenueNetworkBackedBehavior<
  Show[]
> {
  constructor(
    realm: Realm,
    private readonly artistKey: string
  ) {
    super(realm);
  }

  fetchShows(
    api: RelistenApiClient,
    force: boolean
  ): Promise<RelistenApiResponse<ApiShow[] | undefined>> {
    if (!this.artistKey) {
      return Promise.resolve({ type: RelistenApiResponseType.Offline });
    }
    return api.showsByMomentum(this.artistKey.split(','), { force });
  }

  override isLocalDataShowable() {
    return !!this.realm.objectForPrimaryKey(MomentumFeed, this.artistKey);
  }

  override upsert(_localData: Show[], apiData: ApiShow[]) {
    const shows = applyShowSummaries(this.realm, apiData);
    this.realm.create(
      MomentumFeed,
      { artistKey: this.artistKey, shows },
      Realm.UpdateMode.Modified
    );
  }

  override createLocalUpdatingResults() {
    const feeds = this.realm.objects(MomentumFeed).filtered('artistKey == $0', this.artistKey);
    return new RealmProjectionValueStream<Show[]>(
      [feeds],
      () => feeds[0]?.shows.filter((show) => !show.deletedAt) ?? [],
      ['shows', ...SHOW_LIST_KEY_PATHS.map((path) => 'shows.' + path)]
    );
  }
}

export const useShowsByMomentum = (artistUuids: string[]) => {
  const realm = useRealm();
  const artistKey = useMemo(() => [...new Set(artistUuids)].sort().join(','), [artistUuids]);
  const behavior = useMemo(
    () => new ShowsByMomentumNetworkBackedBehavior(realm, artistKey),
    [realm, artistKey]
  );
  return useNetworkBackedBehavior(behavior);
};
