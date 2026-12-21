import { BrowseLoad } from '../catalog';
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

/**
 * The day and artist sets whose shows were downloaded since launch. Today's
 * shows barely change within a day, and every Explore open and Artists tab
 * mount would otherwise download and store them again (hundreds of shows for
 * all artists). A new day misses the set, so it fetches.
 */
const fetchedTodayKeys = new Set<string>();

export class TodayShowsNetworkBackedBehavior extends ShowsWithVenueNetworkBackedBehavior {
  private asOf = new Date();

  constructor(
    public realm: Realm.Realm,
    public artistUuids?: string[],
    options?: NetworkBackedBehaviorOptions,
    private readonly fetchedKey?: string
  ) {
    super(realm, options);
  }

  override get browseKey() {
    return `today:${monthDayOf(this.asOf)}`;
  }

  get trayKey() {
    return `todayTray:${this.artistUuids?.join(',') ?? '*'}`;
  }

  async fetchShows(
    api: RelistenApiClient,
    force: boolean
  ): Promise<RelistenApiResponse<ApiShow[] | undefined>> {
    return api.todayShows(this.asOf, { force });
  }

  // Marked only once the shows are stored: a failed artist lookup must leave
  // the day unfetched so the next visit retries it.
  override upsert(localData: Realm.Results<Show>, apiData: ApiShow[]): void {
    super.upsert(localData, apiData);
    // The endpoint returns all artists. The live query is scoped to this tray.
    this.realm.create(
      BrowseLoad,
      { key: this.trayKey, hasResults: localData.length > 0 },
      Realm.UpdateMode.Modified
    );
    if (this.fetchedKey) {
      fetchedTodayKeys.add(this.fetchedKey);
    }
  }

  override createLocalUpdatingResults(): RealmQueryValueStream<Show> {
    let query = this.realm
      .objects(Show)
      .filtered('displayDate ENDSWITH $0 && deletedAt == nil', `-${monthDayOf(this.asOf)}`);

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
  // In the key, so a render after midnight builds a behavior for the new day.
  const monthDay = monthDayOf();

  const behavior = useMemo(() => {
    const normalizedArtistUuids =
      artistUuidsKey === undefined ? undefined : artistUuidsKey.split(',').filter(Boolean);
    const fetchedKey = `${monthDay}|${artistUuidsKey ?? '*'}`;

    return new TodayShowsNetworkBackedBehavior(
      realm,
      normalizedArtistUuids,
      {
        fetchStrategy: fetchedTodayKeys.has(fetchedKey)
          ? NetworkBackedBehaviorFetchStrategy.NetworkOnlyIfLocalIsNotShowable
          : NetworkBackedBehaviorFetchStrategy.StaleWhileRevalidate,
      },
      fetchedKey
    );
  }, [realm, artistUuidsKey, monthDay]);

  const results = useNetworkBackedBehavior(behavior);
  const previous = realm.objectForPrimaryKey(BrowseLoad, behavior.trayKey);
  return { ...results, reserveTray: previous?.hasResults ?? true };
};
