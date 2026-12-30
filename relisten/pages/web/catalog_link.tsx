import { Redirect } from 'expo-router';
import { useCallback } from 'react';
import type { RelistenApiClient } from '@/relisten/api/client';
import { WebRewriteLoader } from '@/relisten/components/web_rewrite_loader';
import { useNetworkOnlyResults } from '@/relisten/realm/network_backed_behavior_hooks';
import { catalogDestination, type CatalogDetail } from './catalog_destination';

export function CatalogLink(detail: CatalogDetail) {
  const { section, slug, artistUuid } = detail;
  const result = useNetworkOnlyResults(
    `web:${section}:${artistUuid ?? ''}:${slug}`,
    useCallback((api: RelistenApiClient) => catalogDestination(api, detail), [detail])
  );
  if (result.data) return <Redirect withAnchor href={result.data} />;
  if (result.data === null && artistUuid) {
    return (
      <Redirect
        withAnchor
        href={{
          pathname: `/relisten/tabs/(artists)/[artistUuid]/${section}`,
          params: { artistUuid },
        }}
      />
    );
  }
  return (
    <WebRewriteLoader
      unavailable={result.isNetworkLoading ? undefined : 'Page unavailable'}
      retry={() => result.refresh()}
    />
  );
}
