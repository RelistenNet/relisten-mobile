import { Stack } from 'expo-router';
import { FlatList } from 'react-native';
import { collectionsForArtistList } from '@/relisten/components/collection_rows';
import { ItemSeparator } from '@/relisten/components/item_separator';
import { CollectionLink } from '@/relisten/pages/collections/collection_links';
import { CollectionStatus } from '@/relisten/pages/collections/collection_status';
import { usePlayerBottomScrollViewProps } from '@/relisten/player/ui/player_bar_layout';
import { useCollections } from '@/relisten/realm/models/collection_repo';

export default function CollectionsPage() {
  const results = useCollections();
  const scrollProps = usePlayerBottomScrollViewProps({});
  return (
    <>
      <Stack.Screen options={{ title: 'Collections' }} />
      {results.data ? (
        <FlatList
          {...scrollProps}
          data={collectionsForArtistList(results.data, 'all')}
          keyExtractor={(item) => item.id}
          ItemSeparatorComponent={ItemSeparator}
          renderItem={({ item }) => <CollectionLink collection={item} />}
        />
      ) : (
        <CollectionStatus results={results} />
      )}
    </>
  );
}
