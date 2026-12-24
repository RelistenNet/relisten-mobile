import { SortMenu, type SortOption } from '@/relisten/components/filtering/sort_menu';
import { dateChoices } from '@/relisten/components/filtering/catalog_sorts';
import { SortDirection } from '@/relisten/components/filtering/browse_sort';
import { nativeMenuIcons as icons } from '@/relisten/components/menus/native_menu_icons';
import type { FinderQuery, FinderSort } from '@/relisten/api/catalog/show_finder';
import { setName } from './query';

type Option = SortOption & { sort: FinderSort; reverse?: string };

function pair(sort: FinderSort, image: Option['image'], title: string, reverse: string): Option {
  return { sort, image, title, reverse };
}

function options(query: FinderQuery, labels: Record<string, string>): Option[][] {
  const dates = dateChoices('date').map(
    ({ title, image, sortDirection }): Option => ({
      title,
      image,
      sort: { by: 'date', direction: sortDirection === SortDirection.Ascending ? 'asc' : 'desc' },
    })
  );
  const show: Option[] = [
    pair({ by: 'venue', direction: 'asc' }, icons.venue, 'Venue A to Z', 'Venue Z to A'),
    pair({ by: 'duration' }, icons.duration, 'Longest shows', 'Shortest shows'),
    pair({ by: 'tapes' }, icons.tapes, 'Most tapes', 'Fewest tapes'),
    pair({ by: 'rating' }, icons.rating, 'Highest rated', 'Lowest rated'),
    pair({ by: 'review_count' }, icons.reviews, 'Most reviews', 'Fewest reviews'),
    pair({ by: 'plays_30d' }, icons.popular, 'Most plays (30d)', 'Fewest plays (30d)'),
    pair({ by: 'trending' }, icons.trending, 'Trending', 'Trending (low to high)'),
  ];
  if (query.long_jams) show.push(pair({ by: 'jam_count' }, icons.song, 'Most jams', 'Fewest jams'));
  const songs = query.songs ?? [];
  const songGroups = songs.map((rule, i): Option[] => {
    const key = rule.key;
    const prefix = songs.filter((s) => s.song_id === rule.song_id).length > 1 ? i + 1 + '. ' : '';
    const title =
      prefix + [labels[rule.song_id] ?? 'Song', setName(rule)].filter(Boolean).join(' ');
    return [
      // Ascending still uses the longest appearance from each show.
      pair(
        { by: 'longest_seconds', key },
        icons.duration,
        'Longest ' + title,
        'Longest ' + title + ' (low to high)'
      ),
      pair(
        { by: 'total_seconds', key },
        icons.duration,
        'Most time for ' + title,
        'Least time for ' + title
      ),
      pair(
        { by: 'occurrence_count', key },
        icons.song,
        'Most ' + title + ' appearances',
        'Fewest ' + title + ' appearances'
      ),
      pair(
        { by: 'song_plays_30d', key },
        icons.popular,
        'Most ' + title + ' plays (30d)',
        'Fewest ' + title + ' plays (30d)'
      ),
    ];
  });

  // Keep both directions of the active sort together without doubling the
  // menu for every song. Date always offers the same pair as the shows list.
  const sort = query.sort;
  const shuffle: Option = { title: 'Shuffle', sort: { by: 'random' }, image: icons.randomShow };
  if (sort?.by === 'random') return [[shuffle], dates, ...songGroups, show];
  show.push(shuffle);
  const groups = [dates, ...songGroups, show];
  const active = groups.flat().find((o) => o.sort.by === sort?.by && o.sort.key === sort?.key);
  if (active?.reverse) {
    const direction = active.sort.direction === 'asc' ? 'desc' : 'asc';
    const reverse: Option = {
      title: active.reverse,
      image: active.image,
      sort: { ...active.sort, direction },
    };
    return [[active, reverse], ...groups.map((group) => group.filter((o) => o !== active))];
  }

  return groups;
}

export function sortTitle(
  query: FinderQuery,
  labels: Record<string, string>,
  groups = options(query, labels)
) {
  const sort = query.sort ?? { by: 'date' };
  return (
    groups
      .flat()
      .find(
        ({ sort: choice }) =>
          choice.by === sort.by &&
          choice.key === sort.key &&
          (choice.direction ?? 'desc') === (sort.direction ?? 'desc')
      )?.title ?? 'Newest'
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
  return (
    <SortMenu
      groups={groups}
      value={sortTitle(query, labels, groups)}
      onChange={(choice) => onChange(choice.sort)}
    />
  );
}
