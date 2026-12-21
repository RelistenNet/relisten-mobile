import { useAccountScope } from '@/relisten/accounts/account_context';
import { useShouldMakeNetworkRequests } from '@/relisten/util/netinfo';
import type { NetworkBackedResults } from '@/relisten/realm/network_backed_results';
import { PlaybackHistoryEntry } from '@/relisten/realm/models/history/playback_history_entry';
import { useQuery } from '@/relisten/realm/schema';
import { useVisibleAccountUserId } from '@/relisten/accounts/visible_account';
import { filterVisibleHistory } from '@/relisten/history/visible_history';
import { useLibrarySyncService } from '@/relisten/realm/root_services';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

export const LISTENING_HISTORY_PAGE_SIZE = 100;

export type PagedListeningHistory = {
  sync?: NetworkBackedResults<readonly PlaybackHistoryEntry[]>;
  entries: readonly PlaybackHistoryEntry[];
  hasMore: boolean;
  loadMore: () => void;
  totalCount: number;
};

export function usePagedListeningHistory(
  pageSize = LISTENING_HISTORY_PAGE_SIZE
): PagedListeningHistory {
  const owner = useVisibleAccountUserId();
  const syncService = useLibrarySyncService();
  const { isAuthenticated } = useAccountScope();
  const online = useShouldMakeNetworkRequests();
  const status = useSyncExternalStore(syncService.subscribeHistory, syncService.getHistoryStatus);
  // Opening history fetches plays from the account's other devices and Sonos.
  useEffect(() => {
    syncService.requestPlayHistoryPull();
  }, [syncService, owner]);

  const results = useQuery(
    {
      type: PlaybackHistoryEntry,
      query: (query) => filterVisibleHistory(query, owner).sorted('playbackStartedAt', true),
    },
    [owner]
  );
  const [visibleLimit, setVisibleLimit] = useState(pageSize);
  const loadRequested = useRef(false);
  const totalCount = results.length;
  const visibleCount = Math.min(visibleLimit, totalCount);

  useEffect(() => {
    loadRequested.current = false;
  }, [totalCount, visibleCount]);

  const loadMore = useCallback(() => {
    if (loadRequested.current || visibleLimit >= totalCount) {
      return;
    }

    loadRequested.current = true;
    setVisibleLimit((current) => Math.min(current + pageSize, totalCount));
  }, [pageSize, totalCount, visibleLimit]);

  const entries = useMemo(
    () => results.slice(0, visibleCount),
    [results, totalCount, visibleCount]
  );

  return {
    entries,
    sync:
      isAuthenticated && online
        ? {
            data: entries,
            isNetworkLoading: totalCount === 0 && (status === 'loading' || status === 'idle'),
            errors:
              status === 'failed'
                ? [{ message: 'Could not refresh listening history.' }]
                : undefined,
            refresh: () => syncService.requestPlayHistoryPull(),
          }
        : undefined,
    hasMore: visibleCount < totalCount,
    loadMore,
    totalCount,
  };
}
