import type { FinderQuery, FinderSort } from '@/relisten/api/catalog/show_finder';
import { referencedSongs, ruleLabel, showFilters } from './query';

export interface RecentSearch {
  query: FinderQuery;
  labels: Record<string, string>;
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
    return (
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
        .slice(0, 12)
        // Older searches can carry constraints that Finder no longer exposes.
        .map(({ query, labels }) => ({
          query: {
            ...query,
            sort: restoreSort(query.sort),
            tour_id: undefined,
            date_from: undefined,
            date_to: undefined,
            month: undefined,
          },
          labels,
        }))
    );
  } catch {
    // Unreadable local history must not prevent opening Finder.
    return [];
  }
}

// Rule keys are generated per edit. Compare the sort by its rule position,
// so choosing the same song again doesn't create another recent search.
function signature(query: FinderQuery) {
  const { songs, sort, ...filters } = query;
  const normalized = {
    ...filters,
    songs: songs?.map((rule) => ({ ...rule, key: undefined })),
    sort: sort && {
      ...sort,
      key: sort.key ? songs?.findIndex((r) => r.key === sort.key) : undefined,
      direction: sort.direction ?? 'desc',
    },
  };
  return JSON.stringify(normalized, (_key, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)))
      : value
  );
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
  const key = signature(query);
  return [
    { query, labels: names },
    ...previous.filter((item) => signature(item.query) !== key),
  ].slice(0, 12);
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
