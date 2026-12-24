import type { FinderItem, Occurrence } from '@/relisten/api/catalog/show_finder';
import type { TrackId, SourceId } from '@/relisten/api/catalog/resources';

export interface MatchedFile {
  track: Occurrence['track'];
  set: Occurrence['set'];
  sourceId: SourceId;
  shared: boolean;
  names: string[];
  selected: boolean;
  longest: boolean;
}

// A recording may put several songs or returns in one file. A playlist can only
// add the whole file, and any included rule can select it.
export function matchedFiles(item: FinderItem, keys?: ReadonlySet<string>) {
  const files = new Map<TrackId, MatchedFile>();
  if (!item.recommended) return [];
  for (const song of item.matched_songs) {
    if (keys && !keys.has(song.key)) continue;
    for (const occurrence of song.occurrences) {
      const { track, set } = occurrence;
      const file: MatchedFile = files.get(track.id) ?? {
        track,
        set,
        sourceId: item.recommended.source_id,
        shared: false,
        names: [],
        selected: false,
        longest: false,
      };
      if (!file.names.includes(song.name)) file.names.push(song.name);
      file.selected ||= occurrence.selected_by_default;
      file.longest ||= occurrence.is_longest && (track.duration ?? 0) > 0;
      file.shared ||= occurrence.shared_file;
      files.set(track.id, file);
    }
  }
  return Array.from(files.values()).sort((a, b) => a.track.track_position - b.track.track_position);
}

export function matchingIds(
  rows: { item: FinderItem; files: MatchedFile[] }[],
  mode: 'matches' | 'longest' | ReadonlySet<string> = 'matches'
) {
  const ids = new Set<string>();
  for (const row of rows) {
    const files = typeof mode === 'string' ? row.files : matchedFiles(row.item, mode);
    for (const file of files)
      if (mode === 'longest' ? file.longest : file.selected) ids.add(file.track.id);
  }
  return ids;
}
