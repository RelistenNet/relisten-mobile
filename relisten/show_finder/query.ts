import type { Bounds, FinderQuery, SongRule } from '@/relisten/api/catalog/show_finder';

export function setName(rule: SongRule) {
  return !rule.set ? '' : 'number' in rule.set ? 'Set ' + rule.set.number : 'Encore';
}

export function rangeLabel(min?: number, max?: number) {
  if (min === max) return String(min ?? '');
  if (min !== undefined && max !== undefined) return min + '-' + max;
  return min !== undefined ? min + '+' : 'up to ' + max;
}
export function ruleLabel(rule: SongRule, labels: Record<string, string>) {
  const d = rule.duration;
  return [
    labels[rule.song_id] ?? 'Unavailable song',
    setName(rule),
    rule.position,
    rule.occurrences && rangeLabel(rule.occurrences.min, rule.occurrences.max) + ' times',
    d &&
      rangeLabel(
        d.min_seconds === undefined ? undefined : d.min_seconds / 60,
        d.max_seconds === undefined ? undefined : d.max_seconds / 60
      ) +
        ' min ' +
        d.measure,
    rule.segued_from && 'from ' + (labels[rule.segued_from] ?? 'retired song'),
    rule.segued_into && 'into ' + (labels[rule.segued_into] ?? 'retired song'),
  ]
    .filter(Boolean)
    .join(' · ');
}
export function jamLabel(jams: NonNullable<FinderQuery['long_jams']>) {
  return (
    jams.min_songs +
    '+ ' +
    (jams.min_songs === 1 ? 'song' : 'songs') +
    ' of ' +
    jams.min_seconds / 60 +
    '+ min'
  );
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
