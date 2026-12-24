import type { FinderPage } from '@/relisten/api/catalog/show_finder';
import { CatalogHttpError } from '@/relisten/api/catalog/transport';

export interface SearchFailure {
  message: string;
  restart?: boolean;
  retryAt?: number;
  invalid?: boolean;
  timeout?: boolean;
}

function problemCode(error: CatalogHttpError) {
  try {
    return JSON.parse(error.responseBody)?.code;
  } catch {
    return undefined;
  }
}

export function searchFailure(error: unknown): SearchFailure {
  if (error instanceof CatalogHttpError) {
    const code = problemCode(error);
    if (code === 'invalid_cursor')
      return { message: 'These results changed. Refresh to start again.', restart: true };
    if (error.status === 422 || error.status === 413)
      return {
        message:
          'Check the selected songs, dates and ranges. A saved choice may no longer be available.',
        invalid: true,
      };
    return {
      message:
        code === 'normalization_unavailable'
          ? 'Song search is still being prepared for this artist.'
          : error.status === 429
            ? 'Too many searches. Wait a moment and retry.'
            : code === 'finder_timeout'
              ? 'This search timed out. Try a shorter date range.'
              : 'Could not load shows.',
      timeout: code === 'finder_timeout',
      retryAt: Date.now() + (error.retryAfterMs ?? 0),
    };
  }
  return { message: 'Could not load shows. Check your connection and retry.' };
}

// A refresh can move a show between pages. Retain the first recording so a
// selected file never changes below the listener's finger.
export async function nextPage<T>(
  seen: Set<string>,
  cursor: string | undefined,
  read: (cursor?: string) => Promise<FinderPage>,
  current: () => boolean,
  hydrate: (items: FinderPage['items']) => T[]
) {
  do {
    const page = await read(cursor);
    if (!current()) return;
    const fresh = page.items.filter((item) => !seen.has(item.show.id));
    if (fresh.length || !page.next_cursor) {
      const rows = hydrate(fresh);
      for (const item of fresh) seen.add(item.show.id);
      return { rows, total: page.total, years: page.years, cursor: page.next_cursor };
    }
    cursor = page.next_cursor;
  } while (current());
}
