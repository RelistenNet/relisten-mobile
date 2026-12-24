import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import { useAccountScope } from '@/relisten/accounts/account_context';
import type { FinderQuery } from '@/relisten/api/catalog/show_finder';
import { readHistory, remember, type RecentSearch } from './history';

export function restore(query: FinderQuery): FinderQuery {
  return query.sort?.by === 'random' ? { ...query, seed: String(Date.now()) } : query;
}

export function useFinderHistory(artistUuid: string, discovery: boolean) {
  const { scopeId } = useAccountScope();
  const storageKey = 'show-finder:v1:' + scopeId + ':' + artistUuid;
  const [recent, setRecent] = useState<RecentSearch[]>([]);
  const [active, setActive] = useState<RecentSearch>();

  useEffect(() => {
    let current = true;
    void AsyncStorage.getItem(storageKey)
      .then((raw) => readHistory(raw, discovery))
      .catch(() => [])
      .then((saved) => {
        if (!current) return;
        setRecent(saved);
        setActive({ query: restore(saved[0]?.query ?? {}), labels: saved[0]?.labels ?? {} });
      });
    return () => {
      current = false;
    };
  }, [storageKey, discovery]);

  function persist(entries: RecentSearch[]) {
    setRecent(entries);
    void AsyncStorage.setItem(storageKey, JSON.stringify(entries)).catch(() => {});
  }

  function save(query: FinderQuery, labels: Record<string, string>) {
    const entries = remember(recent, query, labels);
    persist(entries);
    // Keep the live shuffle seed for pagination. History has no seed.
    setActive({ query, labels: entries[0].labels });
  }

  return active ? { active, recent, save, clear: () => persist([]) } : undefined;
}
