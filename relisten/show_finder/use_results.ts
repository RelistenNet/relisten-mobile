import { reportFinder } from './rollout';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useAccountScopeSource } from '@/relisten/accounts/account_context';
import { useRelistenApi } from '@/relisten/api/context';
import type { FinderItem, FinderQuery, FinderPage } from '@/relisten/api/catalog/show_finder';
import { useRealm } from '@/relisten/realm/schema';
import { applyShowSummaries } from '@/relisten/realm/catalog_apply';
import { showRowFields } from '@/relisten/components/shows_list';
import { catalogPopularitySnapshot } from '@/relisten/realm/models/popularity';
import { matchedFiles } from './files';
import { nextPage, searchFailure, type SearchFailure } from './pages';

export interface FinderRow {
  fields: ReturnType<typeof showRowFields>;
  popularity: ReturnType<typeof catalogPopularitySnapshot>;
  item: FinderItem;
  files: ReturnType<typeof matchedFiles>;
}
interface Results {
  rows: FinderRow[];
  total?: number;
  years: FinderPage['years'];
  cursor?: string | null;
  error?: SearchFailure;
  loading: boolean;
}
const initial: Results = { rows: [], years: [], loading: false };

export function useResults(artistUuid: string, query: FinderQuery, online: boolean) {
  const { apiClient } = useRelistenApi();
  const realm = useRealm();
  const scopes = useAccountScopeSource();
  const [results, setResults] = useState<Results>(initial);
  const [collecting, setCollecting] = useState(false);
  const seen = useRef(new Set<string>());
  const pending = useRef<AbortController | null>(null);

  function cancel() {
    pending.current?.abort();
    pending.current = null;
  }
  async function load(cursor?: string) {
    if (pending.current || !online) return;
    const controller = new AbortController();
    const scope = scopes.capture();
    pending.current = controller;
    const current = () => !controller.signal.aborted && !realm.isClosed && scopes.isCurrent(scope);
    setResults((r) => ({ ...r, error: undefined, loading: true }));
    const started = Date.now();
    const page = await nextPage(
      seen.current,
      cursor,
      (after) => apiClient.searchShows(artistUuid, query, controller.signal, after),
      current,
      (items) => {
        const shows = realm.write(() =>
          applyShowSummaries(
            realm,
            items.map((i) => i.show)
          )
        );
        return items.map((item, i) => ({
          fields: showRowFields(shows[i]),
          popularity: catalogPopularitySnapshot(item.show.popularity),
          item,
          files: matchedFiles(item),
        }));
      }
    ).catch((error: unknown) => {
      if (current()) {
        const failure = searchFailure(error);
        reportFinder(query, failure.timeout ? 'timeout' : 'error', Date.now() - started);
        setResults((r) => ({ ...r, loading: false, error: failure }));
      }
    });
    if (page && current()) {
      reportFinder(
        query,
        'success',
        Date.now() - started,
        page.rows.filter((r) => !r.item.recommended).length
      );
      setResults((r) => ({
        ...page,
        rows: cursor ? [...r.rows, ...page.rows] : page.rows,
        loading: false,
      }));
    }
    if (pending.current === controller) pending.current = null;
    if (page && current()) return page;
  }

  useLayoutEffect(() => {
    seen.current.clear();
    setResults(initial);
    return cancel;
  }, [query]);
  useEffect(() => {
    if (online && !results.loading && results.total === undefined && !results.error) void load();
    if (!online) {
      cancel();
      if (results.loading) setResults((r) => ({ ...r, loading: false }));
    }
  }, [online, query, results.loading, results.total, results.error]);
  function retry() {
    if (results.error?.restart) {
      seen.current.clear();
      setResults(initial);
    } else void load(results.cursor ?? undefined);
  }
  async function collect() {
    if (pending.current || !online || results.error) return;
    setCollecting(true);
    const rows = [...results.rows];
    let cursor = results.cursor;
    while (cursor) {
      const page = await load(cursor);
      if (!page) {
        setCollecting(false);
        return;
      }
      rows.push(...page.rows);
      cursor = page.cursor;
    }
    setCollecting(false);
    return rows;
  }
  function stop() {
    cancel();
    setCollecting(false);
    setResults((r) => ({ ...r, loading: false }));
  }
  return { ...results, load: retry, collecting, collect, stop };
}
