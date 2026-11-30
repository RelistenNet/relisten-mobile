import { RelistenApiClient, RelistenApiResponse } from '@/relisten/api/client';
import { ShowSummaryResource as ApiShow } from '@/relisten/api/catalog/resources';
import { Show } from '@/relisten/realm/models/show';
import { ShowsWithVenueNetworkBackedBehavior } from '@/relisten/realm/models/shows/show_with_venues_behavior';

import {
  NetworkBackedBehaviorFetchStrategy,
  NetworkBackedBehaviorOptions,
} from '@/relisten/realm/network_backed_behavior';
import { useNetworkBackedBehavior } from '@/relisten/realm/network_backed_behavior_hooks';
import { useRealm } from '@/relisten/realm/schema';
import { RealmQueryValueStream } from '@/relisten/realm/value_streams';
import { useMemo } from 'react';
import Realm from 'realm';

/** "11-29": month and day in the device's time zone, as shows' display dates end. */
export function monthDayOf(date = new Date()) {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');

  return `${month}-${day}`;
}

export class TodayShowsNetworkBackedBehavior extends ShowsWithVenueNetworkBackedBehavior {
  private asOf = new Date();

  constructor(
    public realm: Realm.Realm,
    public artistUuids?: string[],
    options?: NetworkBackedBehaviorOptions
  ) {
    super(realm, options);
  }

  fetchShows(api: RelistenApiClient): Promise<RelistenApiResponse<ApiShow[] | undefined>> {
    return api.todayShows(this.asOf);
  }

  override createLocalUpdatingResults(): RealmQueryValueStream<Show> {
    let query = this.realm
      .objects(Show)
      .filtered('displayDate ENDSWITH $0 && deletedAt == nil', `-${monthDayOf()}`);

    if (this.artistUuids) {
      query = query.filtered('artistUuid in $0', this.artistUuids);
    }

    query = query.sorted('displayDate', true);

    return new RealmQueryValueStream<Show>(this.realm, query);
  }
}

/** Today's shows for these artists, or for every artist when `artistUuids` is omitted. */
export const useTodayShows = (artistUuids?: readonly string[]) => {
  const realm = useRealm();
  // A string key keeps the behavior stable across renders that pass a new
  // array with the same artists. Undefined still means every artist.
  const artistUuidsKey = artistUuids && [...new Set(artistUuids)].sort().join(',');

  const behavior = useMemo(() => {
    const normalizedArtistUuids =
      artistUuidsKey === undefined ? undefined : artistUuidsKey.split(',').filter(Boolean);

    return new TodayShowsNetworkBackedBehavior(realm, normalizedArtistUuids, {
      fetchStrategy: NetworkBackedBehaviorFetchStrategy.NetworkAlwaysFirst,
    });
  }, [realm, artistUuidsKey]);

  return useNetworkBackedBehavior(behavior);
};
