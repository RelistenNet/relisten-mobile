import { useEffect, useMemo, useState } from 'react';
import type { FinderPage, FinderQuery } from '@/relisten/api/catalog/show_finder';
import { useRelistenApi } from '@/relisten/api/context';
import { useShouldMakeNetworkRequests } from '@/relisten/util/netinfo';

export type YearPreview = { bins: FinderPage['years'] } | { message: string };

// The server counts every year before applying the year range and sort.
function filters(query: FinderQuery) {
  return { ...query, years: undefined, sort: undefined, seed: undefined };
}

export function useYearPreview(
  artistUuid: string,
  applied: FinderQuery,
  appliedPreview: YearPreview,
  draft: FinderQuery | undefined
): YearPreview {
  const { apiClient } = useRelistenApi();
  const online = useShouldMakeNetworkRequests();
  const [result, setResult] = useState<{ query: FinderQuery; preview: YearPreview }>();
  const same = useMemo(
    () => draft && JSON.stringify(filters(draft)) === JSON.stringify(filters(applied)),
    [draft, applied]
  );

  useEffect(() => {
    if (same || !online || !draft) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      const { signal } = controller;
      try {
        const years = await apiClient.previewShowYears(artistUuid, filters(draft), signal);
        if (!signal.aborted) setResult({ query: draft, preview: { bins: years } });
      } catch {
        if (!signal.aborted)
          setResult({ query: draft, preview: { message: 'Preview unavailable' } });
      }
    }, 400);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [artistUuid, apiClient, draft, online, same]);

  if (!draft) return { message: 'Check jam filters' };
  if (same) return appliedPreview;
  if (!online) return { message: 'Offline' };
  if (result?.query === draft) return result.preview;
  return { message: 'Updating...' };
}
