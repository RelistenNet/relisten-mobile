import { Redirect } from 'expo-router';
import { useCallback } from 'react';
import { decodeUuidCatalogId } from '@/relisten/api/catalog/identity';
import type { RelistenApiClient } from '@/relisten/api/client';
import { WebRewriteLoader } from '@/relisten/components/web_rewrite_loader';
import { useNetworkOnlyResults } from '@/relisten/realm/network_backed_behavior_hooks';

export default function CollectionLink({
  slug,
  artists,
  year,
}: {
  slug: string;
  artists?: boolean;
  year?: string;
}) {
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

  const collectionUuid = decodeUuidCatalogId(collection.data.id, 'collection');
  if (year) {
    return (
      <Redirect
        withAnchor
        href={{
          pathname: '/relisten/tabs/(artists)/collection/[collectionUuid]/[year]',
          params: { collectionUuid, year },
        }}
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
        params: { collectionUuid },
      }}
    />
  );
}
