import { MaterialIcons } from '@expo/vector-icons';
import { Pressable } from 'react-native';
import { SortMenu, type SortOption } from '@/relisten/components/filtering/sort_menu';
import { nativeMenuIcons as icons } from '@/relisten/components/menus/native_menu_icons';
import type { FinderQuery, FinderSort } from '@/relisten/api/catalog/show_finder';
import { setName } from './query';

type Option = SortOption & { sort: FinderSort };
function options(query: FinderQuery, labels: Record<string, string>): Option[][] {
  const show: Option[] = [
    { title: 'Date', sort: { by: 'date' }, image: icons.show },
    { title: 'Venue', sort: { by: 'venue', direction: 'asc' }, image: icons.venue },
    { title: 'Show length', sort: { by: 'duration' }, image: icons.duration },
    { title: 'Tapes', sort: { by: 'tapes' }, image: icons.tapes },
    { title: 'Rating', sort: { by: 'rating' }, image: icons.rating },
    { title: 'Reviews', sort: { by: 'review_count' }, image: icons.reviews },
    { title: 'Plays (30d)', sort: { by: 'plays_30d' }, image: icons.popular },
    { title: 'Trending', sort: { by: 'trending' }, image: icons.trending },
    { title: 'Shuffle', sort: { by: 'random' }, image: icons.randomShow },
  ];
  if (query.long_jams)
    show.push({ title: 'Jam count', sort: { by: 'jam_count' }, image: icons.song });
  const songs = query.songs ?? [];
  return [
    ...songs.map((rule, i): Option[] => {
      const key = rule.key;
      const prefix = songs.filter((s) => s.song_id === rule.song_id).length > 1 ? i + 1 + '. ' : '';
      const title =
        prefix + [labels[rule.song_id] ?? 'Song', setName(rule)].filter(Boolean).join(' ');
      return [
        {
          title: 'Longest ' + title,
          sort: { by: 'longest_seconds', key },
          image: icons.duration,
        },
        {
          title: 'Total time for ' + title,
          sort: { by: 'total_seconds', key },
          image: icons.duration,
        },
        {
          title: title + ' appearances',
          sort: { by: 'occurrence_count', key },
          image: icons.song,
        },
        {
          title: title + ' plays (30d)',
          sort: { by: 'song_plays_30d', key },
          image: icons.popular,
        },
      ];
    }),
    show,
  ];
}

export function sortTitle(
  query: FinderQuery,
  labels: Record<string, string>,
  groups = options(query, labels)
) {
  const sort = query.sort ?? { by: 'date' };
  return (
    groups.flat().find((o) => o.sort.by === sort.by && o.sort.key === sort.key)?.title ?? 'Date'
  );
}

export function FinderSortMenu({
  query,
  labels,
  onChange,
}: {
  query: FinderQuery;
  labels: Record<string, string>;
  onChange: (sort: FinderSort) => void;
}) {
  const groups = options(query, labels);
  const sort = query.sort ?? { by: 'date' };
  const value = sortTitle(query, labels, groups);
  const ascending = sort.direction === 'asc';
  return (
    <>
      <SortMenu groups={groups} value={value} onChange={(choice) => onChange(choice.sort)} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          sort.by === 'random'
            ? 'Reshuffle'
            : ascending
              ? 'Ascending. Sort descending'
              : 'Descending. Sort ascending'
        }
        onPress={() =>
          onChange(sort.by === 'random' ? sort : { ...sort, direction: ascending ? 'desc' : 'asc' })
        }
        className="mr-2 h-11 w-9 items-center justify-center"
      >
        <MaterialIcons
          name={sort.by === 'random' ? 'shuffle' : ascending ? 'arrow-upward' : 'arrow-downward'}
          size={21}
          color="#65E2FF"
        />
      </Pressable>
    </>
  );
}
