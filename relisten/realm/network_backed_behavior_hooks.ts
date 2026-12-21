import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { RelistenApiClient, RelistenApiClientError, RelistenApiResponse } from '../api/client';
import { useShouldMakeNetworkRequests } from '../util/netinfo';
import { useRelistenApi } from '../api/context';
import { NetworkBackedBehavior } from './network_backed_behavior';
import { NetworkBackedResults } from './network_backed_results';

function requestError(error: unknown): Partial<RelistenApiResponse<never>> {
  const cause = error instanceof Error ? error : new Error(String(error));
  return { error: { error: cause, message: cause.message } };
}

/** Keep the last successful public selections for back navigation, only while online. */
export function useNetworkOnlyResults<T>(
  key: string,
  fetchFromNetwork: (
    api: RelistenApiClient,
    force: boolean
  ) => Promise<RelistenApiResponse<T | undefined>>
): NetworkBackedResults<T | undefined> {
  const { apiClient, selections } = useRelistenApi();
  const online = useShouldMakeNetworkRequests();
  const generation = useRef(0);
  const [state, setState] = useState<{
    key: string;
    data?: T;
    errors?: RelistenApiClientError[];
  }>();

  const refresh = useCallback(
    async (force = true) => {
      if (!online) return;
      const current = ++generation.current;
      const cached = selections.get(key) as T | undefined;
      setState((previous) => ({
        key,
        data: cached ?? (previous?.key === key ? previous.data : undefined),
      }));
      let response = await fetchFromNetwork(apiClient, force).catch(requestError);
      // Join a newer request forced by another screen.
      while (response.superseded && current === generation.current) {
        response = await fetchFromNetwork(apiClient, false).catch(requestError);
      }
      if (current !== generation.current) return;
      const { data, error } = response;
      if (data !== undefined) {
        selections.delete(key);
        selections.set(key, data);
        if (selections.size > 24) selections.delete(selections.keys().next().value!);
      }
      setState((previous) => ({
        key,
        data: data ?? previous?.data,
        errors: error ? [error] : undefined,
      }));
    },
    [apiClient, fetchFromNetwork, key, online, selections]
  );

  useEffect(() => {
    void refresh(false);
    return () => {
      generation.current += 1;
    };
  }, [refresh]);

  if (!online) return { data: undefined, isNetworkLoading: false, refresh };
  const result = state?.key === key ? state : undefined;
  const data = result?.data ?? (selections.get(key) as T | undefined);
  return {
    data,
    errors: result?.errors,
    isNetworkLoading: data === undefined && !result?.errors,
    refresh,
  };
}

export function useNetworkBackedBehavior<TLocalData, TApiData>(
  behavior: NetworkBackedBehavior<TLocalData, TApiData>
): NetworkBackedResults<TLocalData> {
  const { apiClient } = useRelistenApi();
  const online = useShouldMakeNetworkRequests();
  const executor = useMemo(() => behavior.sharedExecutor(apiClient), [behavior, apiClient]);
  // Read the new executor synchronously on a route change. A render with the
  // previous route's managed objects can race the next Realm write.
  const results = useSyncExternalStore(executor.subscribe, executor.currentResults);
  useEffect(() => () => executor.tearDown(), [executor]);
  useEffect(() => {
    if (online) executor.start();
  }, [executor, online]);

  return online
    ? results
    : { ...results, isNetworkLoading: false, errors: undefined, refresh: () => {} };
}
