import { type BrowseOptions, sortByName } from './filtering/browse_sort';
import { descending, nameChoices } from './filtering/catalog_sorts';
import { nativeMenuIcons as icons } from './menus/native_menu_icons';
import { popularSortValue } from '@/relisten/realm/models/popularity';
import { searchForSubstring } from '@/relisten/components/filtering/filters';
import { Artist } from '@/relisten/realm/models/artist';
import { Filter, SortDirection } from '@/relisten/components/filtering/filters';

export enum ArtistSortKey {
  Library = 'library',
  PlayableOffline = 'playableOffline',
  Name = 'name',
  Popular = 'popular',
  Trending = 'trending',
  Shows = 'shows',
  Tapes = 'tapes',
  Search = 'search',
}

export const artistBrowse: BrowseOptions<ArtistSortKey> = {
  noun: 'artist',
  searchPlaceholder: 'Search artists and collections',
  groups: [
    nameChoices(ArtistSortKey.Name),
    [
      descending(ArtistSortKey.Popular, 'Popular', icons.popular),
      descending(ArtistSortKey.Trending, 'Trending', icons.trending),
    ],
    [
      descending(ArtistSortKey.Shows, 'Most shows', icons.show),
      descending(ArtistSortKey.Tapes, 'Most tapes', icons.tapes),
    ],
  ],
};

type ArtistSortFields = Pick<Artist, 'uuid' | 'name' | 'sortName' | 'showCount'> &
  Partial<Pick<Artist, 'popularity' | 'sourceCount'>>;

const name = (artist: ArtistSortFields) => artist.sortName;

export const ARTIST_SORT_FILTERS: Filter<ArtistSortKey, ArtistSortFields>[] = [
  {
    persistenceKey: ArtistSortKey.Name,
    title: 'Name',
    sortDirection: SortDirection.Ascending,
    active: true,
    isNumeric: false,
    sort: sortByName(name),
  },
  {
    persistenceKey: ArtistSortKey.Popular,
    title: 'Popular',
    sortDirection: SortDirection.Descending,
    active: false,
    isNumeric: true,
    sort: sortByName(name, (a) => popularSortValue(a.popularity)),
  },
  {
    persistenceKey: ArtistSortKey.Trending,
    title: 'Trending',
    sortDirection: SortDirection.Descending,
    active: false,
    isNumeric: true,
    sort: sortByName(name, (a) => a.popularity?.momentumScore ?? 0),
  },
  {
    persistenceKey: ArtistSortKey.Shows,
    title: 'Shows',
    sortDirection: SortDirection.Descending,
    active: false,
    isNumeric: true,
    sort: sortByName(name, (a) => a.showCount ?? 0),
  },
  {
    persistenceKey: ArtistSortKey.Tapes,
    title: 'Tapes',
    sortDirection: SortDirection.Descending,
    active: false,
    isNumeric: true,
    sort: sortByName(name, (a) => a.sourceCount ?? 0),
  },
  {
    persistenceKey: ArtistSortKey.Search,
    title: 'Search',
    active: false,
    searchFilter: (artist, searchText) => {
      return searchForSubstring(artist.name, searchText.toLowerCase());
    },
  },
];
