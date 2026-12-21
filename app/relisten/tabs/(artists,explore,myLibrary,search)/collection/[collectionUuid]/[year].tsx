import { useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { NativeMenuView } from '@/relisten/components/menus/native_menu_view';
import Plur from '@/relisten/components/plur';
import { RefreshContextProvider } from '@/relisten/components/refresh_context';
import { RelistenText } from '@/relisten/components/relisten_text';
import { DisappearingHeaderScreen } from '@/relisten/components/screens/disappearing_title_screen';
import { ShowListContainer } from '@/relisten/components/shows_list';
import { YearHeader } from '@/relisten/components/year_header';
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
  if (!results.data) return <CollectionStatus shows results={results} />;

  return (
    <RefreshContextProvider networkBackedResults={results}>
      <DisappearingHeaderScreen
        ScrollableComponent={ShowListContainer}
        ListHeaderComponent={
          <YearHeader
            year={year}
            shows={results.data.length}
            secondaryCount={<Plur word="artist" count={artists.size} />}
          />
        }
        filterOptions={{
          persistence: { key: `collections/${collectionUuid}/years/shows` },
        }}
        extraFilter={
          artists.size > 1
            ? {
                control: (
                  <ArtistFilter artists={artists} selected={selected} onSelect={setArtist} />
                ),
                matches: (show) => !selected || show.artistUuid === selected,
                clear: () => setArtist(''),
              }
            : undefined
        }
        data={[{ data: results.data }]}
        showArtist
        pullToRefresh
      />
    </RefreshContextProvider>
  );
}

function ArtistFilter({
  artists,
  selected,
  onSelect,
}: {
  artists: ReadonlyMap<string, string>;
  selected: string;
  onSelect: (artistUuid: string) => void;
}) {
  const name = artists.get(selected);
  return (
    <NativeMenuView
      actions={[
        { id: 'all', title: 'All Artists' },
        ...[...artists]
          .map(([id, title]) => ({ id, title }))
          .sort((a, b) => a.title.localeCompare(b.title)),
      ]}
      onPressAction={({ nativeEvent }) =>
        onSelect(nativeEvent.event === 'all' ? '' : nativeEvent.event)
      }
      accessibilityLabel={name ? `Filter by artist, ${name}` : 'Filter by artist'}
      accessibilityRole="button"
    >
      <View
        className={`mr-3 rounded-lg border px-2 py-1 ${selected ? 'border-transparent bg-relisten-blue-600' : 'border-relisten-blue-600/30'}`}
      >
        <RelistenText numberOfLines={1} className="max-w-48 text-base font-bold">
          {name ?? 'Artist'} &#9662;
        </RelistenText>
      </View>
    </NativeMenuView>
  );
}
