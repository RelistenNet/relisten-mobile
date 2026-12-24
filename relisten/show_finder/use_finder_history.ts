import Realm from 'realm';
import { useMemo, useState } from 'react';
import { useAccountScope } from '@/relisten/accounts/account_context';
import type { FinderQuery } from '@/relisten/api/catalog/show_finder';
import { FinderHistory } from '@/relisten/realm/models/accounts';
import { useObject, useRealm } from '@/relisten/realm/schema';
import { readHistory, remember, type RecentSearch } from './history';

export function restore(query: FinderQuery): FinderQuery {
  return query.sort?.by === 'random' ? { ...query, seed: String(Date.now()) } : query;
}

export function useFinderHistory(artistUuid: string) {
  const realm = useRealm();
  const { scopeId } = useAccountScope();
  const id = scopeId + ':' + artistUuid;
  const history = useObject(FinderHistory, id);
  const searches = history?.searches;
  const recent = useMemo(() => readHistory(searches), [searches]);
  const [active, setActive] = useState<RecentSearch>(() => ({
    query: restore(recent[0]?.query ?? {}),
    labels: recent[0]?.labels ?? {},
  }));

  function save(query: FinderQuery, labels: Record<string, string>) {
    const entries = remember(recent, query, labels);
    realm.write(() => {
      realm.create(
        FinderHistory,
        { id, scopeId, searches: JSON.stringify(entries) },
        Realm.UpdateMode.Modified
      );
    });
    // Keep the live shuffle seed for pagination. History has no seed.
    setActive({ query, labels: entries[0].labels });
  }

  function clear() {
    if (history) realm.write(() => realm.delete(history));
  }

  return { active, recent, save, clear };
}
