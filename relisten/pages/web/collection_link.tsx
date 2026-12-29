import { Redirect } from 'expo-router';
import { useCallback } from 'react';
import { decodeUuidCatalogId } from '@/relisten/api/catalog/identity';
import type { RelistenApiClient } from '@/relisten/api/client';
import { WebRewriteLoader } from '@/relisten/components/web_rewrite_loader';
import { useNetworkOnlyResults } from '@/relisten/realm/network_backed_behavior_hooks';

export default function CollectionLink({ slug, artists }: { slug: string; artists: boolean }) {
  const collection = useNetworkOnlyResults(
    `collectionBySlug:${slug}`,
    useCallback(
      (api: RelistenApiClient, force: boolean) => api.collectionBySlug(slug, { force }),
      [slug]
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
