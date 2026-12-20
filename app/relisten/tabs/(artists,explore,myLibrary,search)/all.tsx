import { useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { Keyboard } from 'react-native';
import {
  ARTIST_SORT_FILTERS,
  artistBrowse,
  ArtistSortKey,
} from '@/relisten/components/artist_filters';
import {
  type ArtistListEntry,
  ArtistListItem,
  useArtistList,
} from '@/relisten/components/artist_rows';
import { FilterableList } from '@/relisten/components/filtering/filterable_list';
import { type Filter, FilteringProvider } from '@/relisten/components/filtering/filters';
import Plur from '@/relisten/components/plur';
import { RefreshContextProvider } from '@/relisten/components/refresh_context';
import { RelistenText } from '@/relisten/components/relisten_text';
import { ScrollScreen } from '@/relisten/components/screens/ScrollScreen';
import { WebRewriteLoader } from '@/relisten/components/web_rewrite_loader';
import { useAllArtists } from '@/relisten/realm/models/artist_repo';
import {
  useLibraryArtistCatalogUuids,
  useOfflineCatalogUuids,
} from '@/relisten/realm/root_services';

export default function Page() {
  const { search } = useLocalSearchParams();
  const results = useArtistList(useAllArtists());
  const { collectionRows, data: artists } = results;
  const entries = useMemo(
    () => [{ data: [...collectionRows, ...artists] }],
    [collectionRows, artists]
  );
  const library = useLibraryArtistCatalogUuids();
  const offline = useOfflineCatalogUuids('artist');
  const filters: Filter<ArtistSortKey, ArtistListEntry>[] = [
    {
      persistenceKey: ArtistSortKey.Library,
      title: 'My Library',
      active: false,
      filter: (row) => library.has(row.uuid),
    },
    {
      persistenceKey: ArtistSortKey.PlayableOffline,
      title: 'Offline',
      active: false,
      sessionOnly: true,
      filter: (row) => offline.has(row.uuid),
    },
    ...ARTIST_SORT_FILTERS,
  ];

  if (results.isNetworkLoading && !entries[0].data.length) return <WebRewriteLoader />;

  return (
    <ScrollScreen>
      <FilteringProvider
        browse={collectionRows.length ? { ...artistBrowse, noun: 'result' } : artistBrowse}
        filters={filters}
        options={{ persistence: { key: 'artists/all' } }}
      >
        <RefreshContextProvider networkBackedResults={results}>
          <FilterableList
            data={entries}
            initiallySearching={search === '1'}
            isLoading={results.isNetworkLoading}
            ListHeaderComponent={
              <RelistenText className="px-4 py-3 text-2xl font-bold">
                <Plur word="Artist" count={artists.length} />
                {collectionRows.length > 0 && (
                  <>
                    , <Plur word="Collection" count={collectionRows.length} />
                  </>
                )}
              </RelistenText>
            }
            renderItem={({ item }) => <ArtistListItem item={item} />}
            keyboardDismissMode="on-drag"
            onScrollBeginDrag={() => Keyboard.dismiss()}
          />
        </RefreshContextProvider>
      </FilteringProvider>
    </ScrollScreen>
  );
}
