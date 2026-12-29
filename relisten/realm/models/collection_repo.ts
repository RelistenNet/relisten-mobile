import { useCallback, useEffect } from 'react';
import Realm from 'realm';
import { CachedCollection } from './collection';
import type { CollectionSummary } from '@/relisten/api/catalog/resources';
import { RelistenApiClient, RelistenApiResponse } from '@/relisten/api/client';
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

export function useCacheCollectionSummaries(
  data: CollectionSummary | CollectionSummary[] | undefined
) {
  const realm = useRealm();
  useEffect(() => {
    if (!data) {
      return;
    }
    realm.write(() => {
      for (const { id, name, show_count, artist_count } of Array.isArray(data) ? data : [data]) {
        realm.create(
          CachedCollection,
          { id, name, show_count, artist_count },
          Realm.UpdateMode.Modified
        );
      }
    });
  }, [data, realm]);
}

export function useCollections() {
  const collections = useNetworkOnlyResults(
    'collections',
    useCallback((api: RelistenApiClient, force: boolean) => api.collections({ force }), [])
  );
  useCacheCollectionSummaries(collections.data);
  return collections;
}

export function useCollectionArtists(uuid: string) {
  return useNetworkOnlyResults(
    `performers:${uuid}`,
    useCallback(
      (api: RelistenApiClient, force: boolean) => api.collectionArtists(uuid, { force }),
      [uuid]
    )
  );
}

export function useCollection(uuid: string) {
  const summary = useNetworkOnlyResults(
    `collection:${uuid}`,
    useCallback((api: RelistenApiClient, force: boolean) => api.collection(uuid, { force }), [uuid])
  );
  useCacheCollectionSummaries(summary.data);
  const artists = useCollectionArtists(uuid);
  const years = useNetworkOnlyResults(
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
  return useNetworkOnlyResults(
    `collectionShows:${uuid}:${year}`,
    useCallback(
      (api: RelistenApiClient, force: boolean) =>
        fetchCollectionShows(realm, api, uuid, year, force),
      [realm, uuid, year]
    )
  );
}
