import { RelistenApiClientError } from '@/relisten/api/client';

export interface NetworkBackedResults<T> {
  isNetworkLoading: boolean;
  data: T;
  errors?: RelistenApiClientError[];

  refresh: (force?: boolean) => Promise<void> | void;
}

interface NetworkBackedResultsHook<T> {
  results: NetworkBackedResults<T>;
}

export type ExtractDataType<T> = T extends NetworkBackedResults<infer Return> ? Return : T;
export type ExtractHookDataType<T> = T extends NetworkBackedResultsHook<infer Return> ? Return : T;

export function mergeNetworkBackedResults<
  TResults extends {
    [Property in keyof TResults]: NetworkBackedResults<ExtractDataType<TResults[Property]>>;
  },
>(
  results: TResults
): NetworkBackedResults<{
  [Property in keyof TResults]: ExtractDataType<TResults[Property]>;
}> {
  const all: Array<NetworkBackedResults<unknown>> = [];
  const r: {
    [Property in keyof TResults]?: ExtractDataType<TResults[Property]>;
  } = {};
  const errors: RelistenApiClientError[] = [];

  for (const key of Object.keys(results) as Array<keyof TResults>) {
    all.push(results[key]);

    r[key] = results[key].data as ExtractDataType<TResults[typeof key]>;

    const theseErrors = results[key].errors;
    if (theseErrors) {
      errors.push(...theseErrors);
    }
  }

  return {
    // The first result owns the list. Ancillary artist metadata can arrive later.
    isNetworkLoading: all[0].isNetworkLoading,
    data: r as {
      [Property in keyof TResults]: ExtractDataType<TResults[Property]>;
    },
    errors: errors.length > 0 ? errors : undefined,
    async refresh(force = true) {
      await Promise.all(all.map((result) => result.refresh(force)));
    },
  };
}

export function useMergedNetworkBackedResults<
  TResults extends {
    [Property in keyof TResults]: NetworkBackedResultsHook<ExtractHookDataType<TResults[Property]>>;
  },
>(
  results: TResults
): NetworkBackedResults<{
  [Property in keyof TResults]: ExtractHookDataType<TResults[Property]>;
}> {
  const r: {
    [Property in keyof TResults]?: NetworkBackedResults<ExtractHookDataType<TResults[Property]>>;
  } = {};

  for (const key of Object.keys(results) as Array<keyof TResults>) {
    r[key] = results[key].results as NetworkBackedResults<
      ExtractHookDataType<TResults[typeof key]>
    >;
  }

  return mergeNetworkBackedResults(
    r as unknown as {
      [Property in keyof TResults]: NetworkBackedResults<
        Exclude<ExtractHookDataType<TResults[Property]>, unknown>
      >;
    }
  ) as NetworkBackedResults<{
    [Property in keyof TResults]: ExtractHookDataType<TResults[Property]>;
  }>;
}
