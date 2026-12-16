import { Stack, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { NativeMenuView } from '@/relisten/components/menus/native_menu_view';
import { RefreshContextProvider } from '@/relisten/components/refresh_context';
import { RelistenText } from '@/relisten/components/relisten_text';
import { ShowListContainer } from '@/relisten/components/shows_list';
import { CollectionStatus } from '@/relisten/pages/collections/collection_status';
import { useCollectionShows } from '@/relisten/realm/models/collection_repo';

export default function CollectionYearPage() {
  const { collectionUuid, year } = useLocalSearchParams<{
    collectionUuid: string;
    year: string;
  }>();
  const results = useCollectionShows(collectionUuid, Number(year));
  const [artist, setArtist] = useState('');
  const artists = useMemo(
    () => new Map(results.data?.map((show) => [show.artistUuid, show.artist.name])),
    [results.data]
  );
  const selected = artists.has(artist) ? artist : '';
  const sections = useMemo(
    () => [
      {
        data: results.data?.filter((show) => !selected || show.artistUuid === selected) ?? [],
      },
    ],
    [results.data, selected]
  );
  if (!results.data) return <CollectionStatus results={results} />;
  return (
    <RefreshContextProvider networkBackedResults={results}>
      <Stack.Screen options={{ title: year }} />
      {artists.size > 1 && (
        <NativeMenuView
          actions={[
            { id: 'all', title: 'All Artists' },
            ...[...artists]
              .map(([id, title]) => ({ id, title }))
              .sort((a, b) => a.title.localeCompare(b.title)),
          ]}
          onPressAction={({ nativeEvent }) =>
            setArtist(nativeEvent.event === 'all' ? '' : nativeEvent.event)
          }
          accessibilityLabel="Filter by artist"
          accessibilityRole="button"
        >
          <RelistenText className="px-4 py-3 font-semibold">
            {artists.get(selected) ?? 'All Artists'} &#9662;
          </RelistenText>
        </NativeMenuView>
      )}
      <ShowListContainer data={sections} showArtist pullToRefresh />
    </RefreshContextProvider>
  );
}
