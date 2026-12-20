import { useLocalSearchParams } from 'expo-router';
import type { CollectionArtist } from '@/relisten/api/catalog/resources';
import { sortByName } from '@/relisten/components/filtering/browse_sort';
import { nameAndShowChoices } from '@/relisten/components/filtering/catalog_sorts';
import { FilterableList } from '@/relisten/components/filtering/filterable_list';
import {
  type Filter,
  FilteringProvider,
  searchForSubstring,
  SortDirection,
} from '@/relisten/components/filtering/filters';
import { RefreshContextProvider } from '@/relisten/components/refresh_context';
import { CollectionArtistLink } from '@/relisten/pages/collections/collection_links';
import { CollectionStatus } from '@/relisten/pages/collections/collection_status';
import { useCollectionArtists } from '@/relisten/realm/models/collection_repo';

type ArtistRow = CollectionArtist & { uuid: string };
const name = (row: ArtistRow) => row.name;
const filters: Filter<'name' | 'shows' | 'search', ArtistRow>[] = [
  {
    persistenceKey: 'name',
    title: 'Name',
    active: true,
    sortDirection: SortDirection.Ascending,
    sort: sortByName(name),
  },
  {
    persistenceKey: 'shows',
    title: 'Shows',
    active: false,
    sortDirection: SortDirection.Descending,
    sort: sortByName(name, (row) => row.show_count),
  },
  {
    persistenceKey: 'search',
    title: 'Search',
    active: false,
    searchFilter: (row, text) => searchForSubstring(row.name, text.trim().toLowerCase()),
  },
];

export default function CollectionArtistsPage() {
  const { collectionUuid } = useLocalSearchParams<{ collectionUuid: string }>();
  const results = useCollectionArtists(collectionUuid);
  if (!results.data) return <CollectionStatus results={results} />;
  const artists = results.data.map((artist) => ({ ...artist, uuid: artist.artist_id }));
  return (
    <RefreshContextProvider networkBackedResults={results}>
      <FilteringProvider
        browse={{
          noun: 'artist',
          searchPlaceholder: 'Search artists',
          groups: nameAndShowChoices('name', 'shows'),
        }}
        filters={filters}
        options={{ persistence: { key: `collections/${collectionUuid}/artists` } }}
      >
        <FilterableList
          data={[{ data: artists }]}
          keyboardDismissMode="on-drag"
          renderItem={({ item }) => <CollectionArtistLink artist={item} />}
        />
      </FilteringProvider>
    </RefreshContextProvider>
  );
}
