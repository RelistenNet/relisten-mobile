import { useCallback } from 'react';
import type Realm from 'realm';
import { RelistenApiClient, RelistenApiResponse } from '@/relisten/api/client';
import { useRelistenApi } from '@/relisten/api/context';
import { withResponseData } from '@/relisten/api/response_data';
import { applyShowSummaries } from '../catalog_apply';
import { keepRowsWithStoredArtists } from '../catalog_artists';
import { useNetworkOnlyResults } from '../network_backed_behavior_hooks';
import { mergeNetworkBackedResults } from '../network_backed_results';
import { useRealm } from '../schema';
import { Show } from './show';

// Store the ordinary shows and performers. Membership belongs to this request.
export async function fetchCollectionShows(
  realm: Realm,
  api: RelistenApiClient,
  uuid: string,
  year: number,
  force = false
): Promise<RelistenApiResponse<Show[]>> {
  const response = await api.collectionShows(uuid, year, { force });
  if (!response.data || response.superseded) return { ...response, data: undefined };
  const rows = await keepRowsWithStoredArtists(realm, api, response.data);
  if (response.superseded) return { ...response, data: undefined };
  return withResponseData(
    response,
    realm.write(() => applyShowSummaries(realm, rows))
  );
}

function useOnlineList<T>(
  key: string,
  request: (api: RelistenApiClient, force: boolean) => Promise<RelistenApiResponse<T>>
) {
  const { apiClient } = useRelistenApi();
  return useNetworkOnlyResults<T>(
    key,
    useCallback((force: boolean) => request(apiClient, force), [apiClient, request])
  );
}

export function useCollections() {
  return useOnlineList(
    `collections`,
    useCallback((api: RelistenApiClient, force: boolean) => api.collections({ force }), [])
  );
}

export function useCollectionArtists(uuid: string) {
  return useOnlineList(
    `performers:${uuid}`,
    useCallback(
      (api: RelistenApiClient, force: boolean) => api.collectionArtists(uuid, { force }),
      [uuid]
    )
  );
}

export function useCollection(uuid: string) {
  const summary = useOnlineList(
    `collection:${uuid}`,
    useCallback((api: RelistenApiClient, force: boolean) => api.collection(uuid, { force }), [uuid])
  );
  const artists = useCollectionArtists(uuid);
  const years = useOnlineList(
    `collectionYears:${uuid}`,
    useCallback(
      (api: RelistenApiClient, force: boolean) => api.collectionYears(uuid, { force }),
      [uuid]
    )
  );
  return {
    summary,
    artists,
    years,
    results: mergeNetworkBackedResults({ years, summary, artists }, 'years'),
  };
}

export function useCollectionShows(uuid: string, year: number) {
  const realm = useRealm();
  return useOnlineList(
    `collectionShows:${uuid}:${year}`,
    useCallback(
      (api: RelistenApiClient, force: boolean) =>
        fetchCollectionShows(realm, api, uuid, year, force),
      [realm, uuid, year]
    )
  );
}
