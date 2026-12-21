import { recordingKind } from '@/relisten/realm/models/recording_kind';
import type { Source } from '@/relisten/realm/models/source';
import type { SourceRecording } from '@/relisten/realm/models/catalog';
import { recordingProvider } from './recording_notes';

export type TapeSort = 'Recommended' | 'Rating' | 'Most reviews' | 'Recently updated' | 'Longest';
export const tapeTypes = {
  All: 'All',
  SBD: 'Soundboard',
  MATRIX: 'Matrix',
  AUD: 'Audience',
  FM: 'FM',
  Other: 'Other',
};
export type TapeFilter = keyof typeof tapeTypes;

type Tape = Pick<
  Source,
  | 'uuid'
  | 'links'
  | 'source'
  | 'lineage'
  | 'taper'
  | 'transferrer'
  | 'isSoundboard'
  | 'upstreamIdentifier'
  | 'duration'
  | 'avgRating'
  | 'reviewCount'
  | 'updatedAt'
>;

function sortValue(source: Tape, sort: Exclude<TapeSort, 'Recommended'>) {
  switch (sort) {
    case 'Rating':
      return source.avgRating;
    case 'Most reviews':
      return source.reviewCount;
    case 'Recently updated':
      return source.updatedAt.getTime();
    case 'Longest':
      return source.duration ?? 0;
  }
}

// The input is already in recommended order. Stable sorts keep that order for ties.
export function tapeList<T extends Tape>(
  sources: T[],
  recordings: Iterable<
    Pick<SourceRecording, 'sourceUuid' | 'type'> &
      Partial<Pick<SourceRecording, 'equipment' | 'micPosition' | 'mix'>>
  >,
  sort: TapeSort,
  filter: TapeFilter,
  {
    tapeCount = sources.length,
    search,
    offline,
    favorites,
  }: {
    tapeCount?: number;
    search?: string;
    offline?: ReadonlySet<string>;
    favorites?: ReadonlySet<string>;
  } = {}
) {
  if (tapeCount < 4)
    return { visible: sources, showSort: false, chips: [], active: 'All' as const };
  const bySource = new Map(Array.from(recordings, (row) => [row.sourceUuid, row] as const));
  const groups = new Map<TapeFilter, T[]>([['All', sources]]);
  for (const source of sources) {
    const key = recordingKind(bySource.get(source.uuid)?.type, source) ?? 'Other';
    const group = groups.get(key);
    if (group) group.push(source);
    else groups.set(key, [source]);
  }
  const chips = [];
  if (groups.size > 2) {
    for (const key of Object.keys(tapeTypes) as TapeFilter[]) {
      const count = groups.get(key)?.length;
      if (count) chips.push({ key, label: `${tapeTypes[key]} ${count}` });
    }
  }
  const active = chips.length && groups.has(filter) ? filter : 'All';
  const query = search?.trim().toLowerCase();
  const visible = (groups.get(active) ?? sources).filter((source) => {
    if (offline && !offline.has(source.uuid)) return false;
    if (favorites && !favorites.has(source.uuid)) return false;
    if (!query) return true;
    const row = bySource.get(source.uuid);
    const kind = recordingKind(row?.type, source) ?? 'Other';
    return [
      source.taper,
      source.transferrer,
      source.source,
      source.lineage,
      source.upstreamIdentifier,
      recordingProvider(source.links(), source.upstreamIdentifier).name,
      kind,
      tapeTypes[kind],
      row?.equipment,
      row?.micPosition,
      row?.mix,
    ].some((value) => value?.toLowerCase().includes(query));
  });
  if (sort !== 'Recommended') visible.sort((a, b) => sortValue(b, sort) - sortValue(a, sort));
  return { visible, showSort: true, chips, active };
}
