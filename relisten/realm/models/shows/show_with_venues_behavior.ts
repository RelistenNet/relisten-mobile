import { RelistenApiClient, RelistenApiResponse } from '@/relisten/api/client';
import { withResponseData } from '@/relisten/api/response_data';
import { ShowSummaryResource as ApiShow } from '@/relisten/api/catalog/resources';
import { Show } from '@/relisten/realm/models/show';
import {
  NetworkBackedBehavior,
  NetworkBackedBehaviorOptions,
} from '@/relisten/realm/network_backed_behavior';
import { applyShowSummaries } from '@/relisten/realm/catalog_apply';
import Realm from 'realm';
import { keepRowsWithStoredArtists } from '../../catalog_artists';

export abstract class ShowsWithVenueNetworkBackedBehavior extends NetworkBackedBehavior<
  Realm.Results<Show>,
  ApiShow[]
> {
  constructor(realm: Realm.Realm, options?: NetworkBackedBehaviorOptions) {
    super(realm, options);
  }

  abstract fetchShows(
    api: RelistenApiClient,
    forcedRefresh: boolean
  ): Promise<RelistenApiResponse<ApiShow[] | undefined>>;

  async fetchFromApi(api: RelistenApiClient, force: boolean) {
    const response = await this.fetchShows(api, force);
    if (!response.data?.length) {
      return response;
    }

    // A feed names many artists; drop shows whose artist the catalog no longer has.
    const shows = await keepRowsWithStoredArtists(this.realm, api, response.data);
    return withResponseData(response, shows);
  }

  isLocalDataShowable(localData: Realm.Results<Show>): boolean {
    return localData.length > 0;
  }

  override upsert(localData: Realm.Results<Show>, apiData: ApiShow[]): void {
    applyShowSummaries(this.realm, apiData);
  }
}
