import type { SongId } from '@/relisten/api/catalog/resources';
import type { FinderQuery, SongRule } from '@/relisten/api/catalog/show_finder';
import { ChoicePicker, type ChoiceList } from './picker';
import { referencedSongs, updateRule } from './query';
import { SongEditor } from './song_editor';

export type SongAction = 'include' | 'exclude' | SongRule;

export function songActions(query: FinderQuery) {
  const actions = [];
  if ((query.songs?.length ?? 0) < 8)
    actions.push({ action: 'include', label: 'Include song' } as const);
  if ((query.exclude_song_ids?.length ?? 0) < 16)
    actions.push({ action: 'exclude', label: 'Exclude song' } as const);
  return actions;
}

export function SongSheet({
  action,
  query,
  songs,
  close,
  apply,
}: {
  action: SongAction;
  query: FinderQuery;
  songs: ChoiceList<SongId>;
  close: () => void;
  apply: (query: FinderQuery) => void;
}) {
  // Requiring a song in two different sets is valid. Excluding either
  // that song or a required segue partner would make the search impossible.
  const blocked = new Set(action === 'exclude' ? referencedSongs(query) : query.exclude_song_ids);
  const choices = blocked.size
    ? { ...songs, data: songs.data.filter((s) => !blocked.has(s.id)) }
    : songs;
  if (typeof action === 'object') {
    return (
      <SongEditor
        rule={action}
        songs={choices}
        close={close}
        apply={(rule) => apply(updateRule(query, action.key, rule))}
      />
    );
  }
  function add(id: SongId) {
    if (action === 'exclude') {
      apply({ ...query, exclude_song_ids: [...(query.exclude_song_ids ?? []), id] });
    } else {
      const key = String(Date.now());
      apply(updateRule(query, key, { key, song_id: id }));
    }
  }
  return (
    <ChoicePicker
      title={action === 'include' ? 'Include a song' : 'Exclude a song'}
      choices={choices}
      onClose={close}
      onPick={({ id }) => add(id)}
    />
  );
}
