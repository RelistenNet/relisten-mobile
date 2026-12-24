import type { FinderQuery } from '@/relisten/api/catalog/show_finder';
import { jamLabel, rangeLabel, ruleLabel } from './query';

export interface RecentSearch {
  query: FinderQuery;
  labels: Record<string, string>;
}

export function readHistory(value: string | null, discovery: boolean): RecentSearch[] {
  if (!value) return [];
  const rows: RecentSearch[] = JSON.parse(value);
  return rows
    .filter(
      ({ query, labels }) =>
        labels &&
        query &&
        (!query.long_jams || discovery) &&
        (!query.songs ||
          (Array.isArray(query.songs) &&
            query.songs.every((r) => r.song_id.startsWith('song_')))) &&
        (!query.exclude_song_ids || Array.isArray(query.exclude_song_ids))
    )
    .slice(0, 12);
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
  const related = [
    query.venue_id,
    query.tour_id,
    ...(query.exclude_song_ids ?? []),
    ...(query.songs?.flatMap((r) => [r.song_id, r.segued_from, r.segued_into]) ?? []),
  ];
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
      q.long_jams && jamLabel(q.long_jams),
      q.years && rangeLabel(q.years.min, q.years.max),
      q.date_from && 'from ' + q.date_from,
      q.date_to && 'to ' + q.date_to,
      q.month && 'month ' + q.month,
      q.venue_id && labels[q.venue_id],
      q.tour_id && labels[q.tour_id],
      q.city,
      q.region,
      q.country,
      q.soundboard_only && 'SBD',
      ...(q.exclude_song_ids?.map((id) => 'Without ' + (labels[id] ?? 'unavailable song')) ?? []),
    ]
      .filter(Boolean)
      .join(' · ') || 'All shows'
  );
}
