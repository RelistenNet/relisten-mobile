import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RelistenApiClientError, RelistenApiResponse } from '../api/client';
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
  fetchFromNetwork: (force: boolean) => Promise<RelistenApiResponse<T | undefined>>
): NetworkBackedResults<T | undefined> {
  const { selections } = useRelistenApi();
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
      const cached = () => selections.get(key) as T | undefined;
      setState((previous) => ({
        key,
        data: cached() ?? (previous?.key === key ? previous.data : undefined),
      }));
      let response = await fetchFromNetwork(force).catch(requestError);
      // Join a newer request forced by another screen.
      while (response.superseded && current === generation.current) {
        response = await fetchFromNetwork(false).catch(requestError);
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
        data: data ?? cached() ?? previous?.data,
        errors: error ? [error] : undefined,
      }));
    },
    [fetchFromNetwork, key, online, selections]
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
  // This state is intentionally keyed by executor identity, not just by results.
  // When a route param changes we can build a new behavior/executor immediately,
  // but React will otherwise keep rendering the previous executor's Realm-backed
  // results until the new effect subscribes and emits. Under Fabric/Hermes that
  // stale handoff window was enough to diff invalid managed objects from the
  // previous screen while the next query/upsert was already running.
  const [state, setState] = useState(() => ({
    executor,
    results: executor.currentResults(),
  }));

  // If render has already moved to a different executor, prefer its current
  // snapshot immediately instead of waiting for the effect below to commit.
  const results = state.executor === executor ? state.results : executor.currentResults();

  useEffect(() => {
    // This setState is deliberate: it closes the executor transition window as
    // soon as the new executor becomes active so React stops rendering Realm
    // objects owned by the previous behavior.
    setState({
      executor,
      results: executor.currentResults(),
    });

    const output = executor.start();
    const tearDownListener = output.addListener((newResults) => {
      setState((currentState) => {
        // Ignore late emissions from an executor that has already been replaced.
        if (currentState.executor !== executor) {
          return currentState;
        }

        return {
          executor,
          results: newResults,
        };
      });
    });

    return () => {
      tearDownListener();
      executor.tearDown();
    };
  }, [executor]);

  return online ? results : { ...results, isNetworkLoading: false, errors: undefined };
}
