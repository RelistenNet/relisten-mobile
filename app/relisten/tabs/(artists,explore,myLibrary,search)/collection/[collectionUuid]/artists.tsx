import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import type { TextInputInstance } from 'react-native';
import { SearchFilterBar } from '@/relisten/components/filtering/filter_bar';
import { searchForSubstring } from '@/relisten/components/filtering/filters';
import { RefreshContextProvider } from '@/relisten/components/refresh_context';
import { RelistenFlatList } from '@/relisten/components/relisten_flat_list';
import { RelistenText } from '@/relisten/components/relisten_text';
import { CollectionArtistLink } from '@/relisten/pages/collections/collection_links';
import { CollectionStatus } from '@/relisten/pages/collections/collection_status';
import { useCollectionArtists } from '@/relisten/realm/models/collection_repo';

export default function CollectionArtistsPage() {
  const { collectionUuid } = useLocalSearchParams<{ collectionUuid: string }>();
  const results = useCollectionArtists(collectionUuid);
  const input = useRef<TextInputInstance>(null);
  const [query, setQuery] = useState('');
  useFocusEffect(useCallback(() => () => input.current?.blur(), []));
  const artists = useMemo(
    () =>
      results.data
        ?.map((artist) => ({ ...artist, id: artist.artist_id }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [results.data]
  );
  if (!artists) return <CollectionStatus results={results} />;

  const search = query.trim().toLowerCase();
  return (
    <RefreshContextProvider networkBackedResults={results}>
      <RelistenFlatList
        data={artists.filter((artist) => searchForSubstring(artist.name, search))}
        ListHeaderComponent={
          <SearchFilterBar
            innerRef={input}
            search={setQuery}
            searchText={query}
            exitSearch={() => setQuery('')}
            placeholder="Search artists"
          />
        }
        ListEmptyComponent={
          <RelistenText className="p-4 text-center">No matching artists</RelistenText>
        }
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        pullToRefresh
        renderItem={({ item }) => <CollectionArtistLink artist={item} />}
      />
    </RefreshContextProvider>
  );
}
