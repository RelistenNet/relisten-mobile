import { Redirect, useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';
import { decodeUuidCatalogId } from '@/relisten/api/catalog/identity';
import type { RelistenApiClient } from '@/relisten/api/client';
import { WebRewriteLoader } from '@/relisten/components/web_rewrite_loader';
import { useNetworkOnlyResults } from '@/relisten/realm/network_backed_behavior_hooks';

export default function CollectionPage({ artists = false }: { artists?: boolean }) {
  const { collectionSlug } = useLocalSearchParams<{ collectionSlug: string }>();
  const collection = useNetworkOnlyResults(
    `collectionBySlug:${collectionSlug}`,
    useCallback(
      (api: RelistenApiClient, force: boolean) => api.collectionBySlug(collectionSlug, { force }),
      [collectionSlug]
    )
  );

  if (!collection.data) {
    return (
      <WebRewriteLoader
        unavailable={collection.isNetworkLoading ? undefined : 'Collection unavailable'}
        retry={() => collection.refresh()}
      />
    );
  }

  return (
    <Redirect
      withAnchor
      href={{
        pathname: artists
          ? '/relisten/tabs/(artists)/collection/[collectionUuid]/artists'
          : '/relisten/tabs/(artists)/collection/[collectionUuid]/',
        params: {
          collectionUuid: decodeUuidCatalogId(collection.data.id, 'collection'),
        },
      }}
    />
  );
}
