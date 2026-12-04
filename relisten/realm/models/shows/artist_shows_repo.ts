import {
  RelistenApiClient,
  RelistenApiResponse,
  RelistenApiResponseType,
} from '@/relisten/api/client';
import { ShowSummaryResource as ApiShow } from '@/relisten/api/catalog/resources';
import { Show } from '@/relisten/realm/models/show';
import { ShowsWithVenueNetworkBackedBehavior } from '@/relisten/realm/models/shows/show_with_venues_behavior';
import { NetworkBackedBehaviorOptions } from '@/relisten/realm/network_backed_behavior';
import { useNetworkBackedBehavior } from '@/relisten/realm/network_backed_behavior_hooks';
import { useRealm } from '@/relisten/realm/schema';
import { RealmQueryValueStream } from '@/relisten/realm/value_streams';
import { useMemo } from 'react';
import Realm from 'realm';

/** All of one artist's shows, for the compact artist page. */
class ArtistShowsNetworkBackedBehavior extends ShowsWithVenueNetworkBackedBehavior {
  constructor(
    realm: Realm.Realm,
    private readonly artistUuid: string,
    options?: NetworkBackedBehaviorOptions
  ) {
    super(realm, options);
  }

  fetchShows(api: RelistenApiClient): Promise<RelistenApiResponse<ApiShow[] | undefined>> {
    if (!this.artistUuid) {
      return Promise.resolve({ type: RelistenApiResponseType.Offline, data: undefined });
    }

    return api.artistShows(this.artistUuid);
  }

  override createLocalUpdatingResults(): RealmQueryValueStream<Show> {
    return new RealmQueryValueStream<Show>(
      this.realm,
      this.realm
        .objects(Show)
        .filtered('artistUuid == $0 && deletedAt == nil', this.artistUuid)
        .sorted('date')
    );
  }
}

export function useArtistShows(artistUuid: string) {
  const realm = useRealm();
  const behavior = useMemo(
    () => new ArtistShowsNetworkBackedBehavior(realm, artistUuid),
    [artistUuid, realm]
  );

  return useNetworkBackedBehavior(behavior);
}
