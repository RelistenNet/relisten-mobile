import type { RelistenApiClient } from '@/relisten/api/client';
import { useCallback } from 'react';
import { withResponseData } from '@/relisten/api/response_data';
import { applyShowSummaries } from '../../catalog_apply';
import { ensureCatalogArtist } from '../../catalog_artists';
import { useNetworkOnlyResults } from '../../network_backed_behavior_hooks';
import { useQuery, useRealm } from '../../schema';
import { Show } from '../show';

export enum RecentShowTabs {
  Performed = 'performed',
  Updated = 'updated',
  Added = 'added',
}

const sortKeys = { top: 'avgRating', performed: 'date', updated: 'updatedAt', added: 'createdAt' };

export function useRankedShows(artistUuid: string, ranking: keyof typeof sortKeys) {
  const realm = useRealm();
  const result = useNetworkOnlyResults(
    `ranked:${artistUuid}:${ranking}`,
    useCallback(
      async (apiClient: RelistenApiClient, force: boolean) => {
        await ensureCatalogArtist(realm, apiClient, artistUuid);
        const fetchShows = {
          top: () => apiClient.topShow(artistUuid, { force }),
          performed: () => apiClient.recentPerformedShows(artistUuid, { force }),
          updated: () => apiClient.recentUpdatedShows(artistUuid, { force }),
          added: () => apiClient.recentlyAddedShows(artistUuid, { force }),
        };
        const response = await fetchShows[ranking]();
        const { data } = response;
        if (!data || response.superseded) return withResponseData(response, undefined);
        const shows = realm.write(() => applyShowSummaries(realm, data));
        // The API selects by newest recording. Like web, order the selection
        // by the show's creation date shown in the Added tab.
        if (ranking === 'added')
          shows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        return withResponseData(response, shows);
      },
      [realm, artistUuid, ranking]
    )
  );

  // The catalog can approximate the ranking offline, but only the endpoint
  // knows which shows made its selection, including a successful empty list.
  const cached = useQuery(
    Show,
    (rows) =>
      rows
        .filtered('artistUuid == $0 && deletedAt == nil', artistUuid)
        .sorted(sortKeys[ranking], true),
    [artistUuid, ranking]
  );
  return { ...result, data: result.data ?? cached.slice(0, 25) };
}
