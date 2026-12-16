import { NonSearchFilterBar, SearchFilterBar } from '@/relisten/components/filtering/filter_bar';
import {
  FilteringProvider,
  SortDirection,
  useFilters,
} from '@/relisten/components/filtering/filters';
import { RefreshContextProvider } from '@/relisten/components/refresh_context';
import {
  RelistenSectionData,
  RelistenSectionList,
} from '@/relisten/components/relisten_section_list';
import { RelistenText } from '@/relisten/components/relisten_text';
import { WebRewriteLoader } from '@/relisten/components/web_rewrite_loader';
import {
  type ArtistListEntry,
  ArtistListItem,
  useArtistList,
} from '@/relisten/components/artist_rows';
import { ARTIST_SORT_FILTERS, ArtistSortKey } from '@/relisten/components/artist_filters';
import { useAllArtists } from '@/relisten/realm/models/artist_repo';
import Plur from '@/relisten/components/plur';
import { type ReactElement, useMemo, useRef } from 'react';
import { Keyboard, ScrollView, TextInputInstance, View } from 'react-native';
import { ScrollScreen } from '@/relisten/components/screens/ScrollScreen';

const AllArtistsHeader = ({
  artistCount,
  collectionCount,
}: {
  artistCount: number;
  collectionCount: number;
}) => {
  const searchInputRef = useRef<TextInputInstance>(null);
  const { filters, onFilterButtonPress, onSearchTextChanged, searchText } = useFilters<
    ArtistSortKey,
    ArtistListEntry
  >();

  return (
    <View>
      <RelistenText className="px-4 pt-4 text-2xl font-bold">
        <Plur word="Artist" count={artistCount} />
        {collectionCount > 0 && (
          <>
            {' '}
            · <Plur word="Collection" count={collectionCount} />
          </>
        )}
      </RelistenText>
      <ScrollView horizontal keyboardShouldPersistTaps="handled">
        <NonSearchFilterBar
          filters={filters}
          onFilterButtonPress={onFilterButtonPress}
          enterSearch={() => searchInputRef.current?.focus()}
        />
      </ScrollView>
      <SearchFilterBar
        search={onSearchTextChanged}
        exitSearch={() => onSearchTextChanged('')}
        searchText={searchText}
        innerRef={searchInputRef}
      />
    </View>
  );
};

const AllArtistsList = ({
  entries,
  isLoading,
  listHeader,
}: {
  entries: ArtistListEntry[];
  isLoading: boolean;
  listHeader: ReactElement;
}) => {
  const { filter, searchText } = useFilters<ArtistSortKey, ArtistListEntry>();

  const data = useMemo(() => {
    return filter([...entries], searchText);
  }, [entries, filter, searchText]);

  if (isLoading && data.length === 0) {
    return <WebRewriteLoader />;
  }

  const sectionedData: RelistenSectionData<ArtistListEntry> = [{ data }];

  return (
    <RelistenSectionList
      data={sectionedData}
      ListHeaderComponent={listHeader}
      renderItem={({ item }) => <ArtistListItem item={item} />}
      keyboardDismissMode="on-drag"
      onScrollBeginDrag={() => Keyboard.dismiss()}
      pullToRefresh
    />
  );
};

export default function Page() {
  const allArtists = useArtistList(useAllArtists());
  const { collectionRows } = allArtists;

  return (
    <ScrollScreen>
      <FilteringProvider
        filters={ARTIST_SORT_FILTERS}
        options={{
          persistence: { key: 'artists/all' },
          default: {
            persistenceKey: ArtistSortKey.Name,
            sortDirection: SortDirection.Ascending,
            active: true,
          },
        }}
      >
        <RefreshContextProvider networkBackedResults={allArtists}>
          <AllArtistsList
            entries={[...collectionRows, ...allArtists.data]}
            isLoading={allArtists.isNetworkLoading}
            listHeader={
              <AllArtistsHeader
                artistCount={allArtists.data.length}
                collectionCount={collectionRows.length}
              />
            }
          />
        </RefreshContextProvider>
      </FilteringProvider>
    </ScrollScreen>
  );
}
