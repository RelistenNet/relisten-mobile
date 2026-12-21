import { RelistenApiClientError } from '@/relisten/api/client';

export interface NetworkBackedResults<T> {
  isNetworkLoading: boolean;
  data: T;
  errors?: RelistenApiClientError[];

  refresh: (force?: boolean) => Promise<void> | void;
}

/** The primary list owns loading and retry UI. Pulling refreshes the whole page. */
export function mergeNetworkBackedResults<T extends object>(
  results: { [K in keyof T]: NetworkBackedResults<T[K]> },
  primary: keyof T
): NetworkBackedResults<T> {
  const data = {} as T;
  const keys = Object.keys(results) as (keyof T)[];
  for (const key of keys) data[key] = results[key].data;
  return {
    ...results[primary],
    data,
    async refresh(force = true) {
      await Promise.all(keys.map((key) => results[key].refresh(force)));
    },
  };
}
