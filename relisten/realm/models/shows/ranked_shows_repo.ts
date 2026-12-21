import { useCallback } from 'react';
import { useRelistenApi } from '@/relisten/api/context';
import { withResponseData } from '@/relisten/api/response_data';
import { applyShowSummaries } from '../../catalog_apply';
import { ensureCatalogArtist } from '../../catalog_artists';
import { useNetworkOnlyResults } from '../../network_backed_behavior_hooks';
import { useQuery, useRealm } from '../../schema';
import { Show } from '../show';

export enum RecentShowTabs {
  Performed = 'performed',
  Updated = 'updated',
}

const sortKeys = { top: 'avgRating', performed: 'date', updated: 'updatedAt' };

export function useRankedShows(artistUuid: string, ranking: keyof typeof sortKeys) {
  const realm = useRealm();
  const { apiClient } = useRelistenApi();
  const result = useNetworkOnlyResults(
    `ranked:${artistUuid}:${ranking}`,
    useCallback(
      async (force: boolean) => {
        await ensureCatalogArtist(realm, apiClient, artistUuid);
        const response = await (ranking === 'top'
          ? apiClient.topShow(artistUuid, { force })
          : ranking === 'performed'
            ? apiClient.recentPerformedShows(artistUuid, { force })
            : apiClient.recentUpdatedShows(artistUuid, { force }));
        const { data } = response;
        if (!data || response.superseded) return withResponseData(response, undefined);
        return withResponseData(
          response,
          realm.write(() => applyShowSummaries(realm, data))
        );
      },
      [realm, apiClient, artistUuid, ranking]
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
