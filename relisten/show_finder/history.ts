import type { FinderQuery, FinderSort } from '@/relisten/api/catalog/show_finder';
import { referencedSongs, ruleLabel, showFilters } from './query';

export interface RecentSearch {
  query: FinderQuery;
  labels: Record<string, string>;
  lastUsedAt?: number;
}

function restoreSort(sort?: FinderSort): FinderSort | undefined {
  if (sort?.by === 'plays_30d') return { ...sort, by: 'plays_1y' };
  if (sort?.by === 'song_plays_30d') return { ...sort, by: 'song_plays_1y' };
  return sort;
}

export function readHistory(value?: string): RecentSearch[] {
  if (!value) return [];
  try {
    const rows: RecentSearch[] = JSON.parse(value);
    return distinctSearches(
      rows
        .filter(
          ({ query, labels }) =>
            labels &&
            query &&
            (!query.songs ||
              (Array.isArray(query.songs) &&
                query.songs.every((r) => r.song_id.startsWith('song_')))) &&
            (!query.exclude_song_ids || Array.isArray(query.exclude_song_ids))
        )
        // Older searches can carry constraints that Finder no longer exposes.
        .map(({ query, labels, lastUsedAt }) => ({
          query: {
            ...query,
            sort: restoreSort(query.sort),
            tour_id: undefined,
            date_from: undefined,
            date_to: undefined,
            month: undefined,
          },
          labels,
          lastUsedAt,
        }))
    );
  } catch {
    // Unreadable local history must not prevent opening Finder.
    return [];
  }
}

// Sort and generated song keys affect how we reopen a search, not which shows match.
function signature(query: FinderQuery) {
  const filters = {
    ...query,
    sort: undefined,
    seed: undefined,
    songs: query.songs?.map((rule) => ({ ...rule, key: undefined })),
  };
  return JSON.stringify(filters, (_key, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)))
      : value
  );
}

// History is newest first, including older versions that saved each sort separately.
function distinctSearches(entries: RecentSearch[]) {
  const seen = new Set<string>();
  const recent: RecentSearch[] = [];
  for (const entry of entries) {
    const key = signature(entry.query);
    if (seen.has(key)) continue;
    seen.add(key);
    recent.push(entry);
    if (recent.length === 12) break;
  }
  return recent;
}

export function remember(
  previous: RecentSearch[],
  active: FinderQuery,
  labels: Record<string, string>
) {
  const query = { ...active, seed: undefined };
  const related = [query.venue_id, ...referencedSongs(query)];
  const names: Record<string, string> = {};
  for (const id of related) if (id && labels[id]) names[id] = labels[id];
  return distinctSearches([{ query, labels: names, lastUsedAt: Date.now() }, ...previous]);
}

export function describeSearch({ query: q, labels }: RecentSearch) {
  return (
    [
      ...(q.songs ?? []).map((rule) => ruleLabel(rule, labels)),
      q.q,
      ...showFilters(q, labels).map((filter) => filter.label),
    ]
      .filter(Boolean)
      .join(', ') || 'All shows'
  );
}
