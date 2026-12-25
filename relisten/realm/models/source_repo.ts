import { useNetworkOnlyResults } from '@/relisten/realm/network_backed_behavior_hooks';
import type { RelistenApiClient } from '@/relisten/api/client';
import { useCallback } from 'react';

export function useSourceReviews(sourceUuid: string) {
  return useNetworkOnlyResults(
    `reviews:${sourceUuid}`,
    useCallback(
      (api: RelistenApiClient, force: boolean) => api.sourceReviews(sourceUuid, { force }),
      [sourceUuid]
    )
  );
}

export function useSourceTextFiles(sourceUuid: string) {
  return useNetworkOnlyResults(
    `text-files:${sourceUuid}`,
    useCallback(
      (api: RelistenApiClient, force: boolean) => api.sourceTextFiles(sourceUuid, { force }),
      [sourceUuid]
    )
  );
}
