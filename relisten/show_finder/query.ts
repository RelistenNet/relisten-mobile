import type { Bounds, FinderQuery, SongRule } from '@/relisten/api/catalog/show_finder';

export const DEFAULT_LONG_JAMS = { min_songs: 2, min_seconds: 1200 };

export function songIds(rule: SongRule) {
  return [rule.song_id, rule.segued_from, rule.segued_into].filter((id) => id !== undefined);
}

export function referencedSongs(query: FinderQuery) {
  return [...(query.songs?.flatMap(songIds) ?? []), ...(query.exclude_song_ids ?? [])];
}

export function unavailableSongs(query: FinderQuery, songs: { id: string }[]) {
  const available = new Set(songs.map((s) => s.id));
  return [...new Set(referencedSongs(query).filter((id) => !available.has(id)))];
}

// Jam count is only a valid sort when the request defines a long jam.
export function withJams(query: FinderQuery, jams?: FinderQuery['long_jams']): FinderQuery {
  return {
    ...query,
    long_jams: jams,
    sort: !jams && query.sort?.by === 'jam_count' ? undefined : query.sort,
  };
}

export function setName(rule: SongRule) {
  return !rule.set ? '' : 'number' in rule.set ? 'Set ' + rule.set.number : 'Encore';
}

export function rangeLabel(min?: number, max?: number) {
  if (min === max) return String(min ?? '');
  if (min !== undefined && max !== undefined) return min + '-' + max;
  return min !== undefined ? min + '+' : 'up to ' + max;
}
export function minuteText(seconds?: number) {
  // Two decimal places round-trip whole seconds in the minute fields.
  return seconds === undefined ? undefined : Number((seconds / 60).toFixed(2));
}

export function ruleLabel(rule: SongRule, labels: Record<string, string>, compact = false) {
  const d = rule.duration;
  const counts = rule.occurrences;
  const range = counts && rangeLabel(counts.min, counts.max);
  return [
    labels[rule.song_id] ?? 'Unavailable song',
    setName(rule),
    rule.position,
    range && (compact ? range + 'x' : range === '1' ? 'once' : range + ' times'),
    d &&
      rangeLabel(minuteText(d.min_seconds), minuteText(d.max_seconds)) +
        ' min' +
        (d.measure === 'total' ? ' total' : compact ? '' : ' longest'),
    rule.segued_from && 'from ' + (labels[rule.segued_from] ?? 'retired song'),
    rule.segued_into && 'into ' + (labels[rule.segued_into] ?? 'retired song'),
  ]
    .filter(Boolean)
    .join(', ');
}
export function jamLabel(jams: NonNullable<FinderQuery['long_jams']>) {
  const songs = jams.min_songs === 1 ? 'Any song' : 'Any ' + jams.min_songs + '+ songs';
  return (
    songs + ', ' + minuteText(jams.min_seconds) + '+ min' + (jams.min_songs === 1 ? '' : ' each')
  );
}

export function monthName(month: number) {
  return new Date(2000, month - 1, 1).toLocaleString('en-US', {
    month: 'long',
  });
}

// The chip and recent-search summary describe the same restriction.
export function showFilters(q: FinderQuery, labels: Record<string, string>) {
  const filters: { key: string; label: string; remove: () => FinderQuery }[] = [];
  function add(key: keyof FinderQuery, label?: string) {
    if (label) filters.push({ key, label, remove: () => ({ ...q, [key]: undefined }) });
  }
  if (q.long_jams)
    filters.push({
      key: 'long_jams',
      label: jamLabel(q.long_jams),
      remove: () => withJams(q),
    });
  if (q.years) add('years', rangeLabel(q.years.min, q.years.max));
  if (q.date_from) add('date_from', 'From ' + q.date_from);
  if (q.date_to) add('date_to', 'To ' + q.date_to);
  if (q.month) add('month', monthName(q.month));
  if (q.venue_id) add('venue_id', labels[q.venue_id] ?? 'Unavailable venue');
  add('city', q.city);
  add('region', q.region);
  add('country', q.country);
  if (q.soundboard_only) add('soundboard_only', 'SBD');
  return [...exclusionFilters(q, labels), ...filters];
}

export function exclusionFilters(query: FinderQuery, labels: Record<string, string>) {
  const excluded = query.exclude_song_ids ?? [];
  return excluded.map((id) => ({
    key: id,
    label: 'Without ' + (labels[id] ?? 'unavailable song'),
    remove: () => {
      const remaining = excluded.filter((other) => other !== id);
      return { ...query, exclude_song_ids: remaining.length ? remaining : undefined };
    },
  }));
}

export function updateRule(query: FinderQuery, key: string, rule?: SongRule): FinderQuery {
  const next = [...(query.songs ?? [])];
  const index = next.findIndex((s) => s.key === key);
  if (index < 0 && rule) next.push(rule);
  if (index >= 0) next.splice(index, 1, ...(rule ? [rule] : []));
  return {
    ...query,
    songs: next.length ? next : undefined,
    sort: !rule && query.sort?.key === key ? undefined : query.sort,
  };
}
export function bounds(min: string, max: string): Bounds | undefined {
  return min || max
    ? { min: min ? Number(min) : undefined, max: max ? Number(max) : undefined }
    : undefined;
}
export function validBounds(range?: Bounds, minimum = 1) {
  if (!range) return true;
  return (
    [range.min, range.max].every(
      (n) => n === undefined || (Number.isSafeInteger(n) && n >= minimum && n <= 2147483647)
    ) && (range.min ?? minimum) <= (range.max ?? Infinity)
  );
}
export function minutes(value: string) {
  return value ? Math.round(Number(value.replace(',', '.')) * 60) : undefined;
}
export function numberText(n?: number) {
  return n === undefined ? '' : String(n);
}
