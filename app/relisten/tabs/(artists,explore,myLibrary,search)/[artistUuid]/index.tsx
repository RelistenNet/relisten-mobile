import { useGroupSegment } from '@/relisten/util/routes';
import { FavoriteHeaderButtons } from '@/relisten/components/header_buttons';
import { SortDirection } from '@/relisten/components/filtering/filters';
import { RefreshContextProvider } from '@/relisten/components/refresh_context';
import { RelistenText } from '@/relisten/components/relisten_text';
import { DisappearingHeaderScreen } from '@/relisten/components/screens/disappearing_title_screen';
import { artistPageLayout } from '@/relisten/pages/artist/artist_page_layout';
import { CompactArtistPage } from '@/relisten/pages/artist/compact_artist_page';
import { YearFilterKey } from '@/relisten/pages/artist/years_filters';
import { YearsListContainer } from '@/relisten/pages/artist/years_list';
import { Artist } from '@/relisten/realm/models/artist';
import { useArtist } from '@/relisten/realm/models/artist_repo';
import { useYears } from '@/relisten/realm/models/year_repo';
import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { ActivityIndicator, Platform, Share, View } from 'react-native';

export default function Page() {
  const navigation = useNavigation();
  const router = useRouter();
  const group = useGroupSegment();
  const { artistUuid } = useLocalSearchParams();
  const artistResults = useArtist(String(artistUuid));
  const artist = artistResults.data;

  useEffect(() => {
    navigation.setOptions({ title: artist?.name });
  }, [artist, navigation]);

  // The layout depends on the artist's show count, so a cold artist waits for it.
  if (!artist) {
    return (
      <View className="flex-1 items-center justify-center">
        {artistResults.isNetworkLoading ? (
          <ActivityIndicator size="large" color="white" />
        ) : (
          <RelistenText className="text-gray-300">This artist isn&apos;t available.</RelistenText>
        )}
      </View>
    );
  }

  return (
    <>
      <FavoriteHeaderButtons
        favorite={{ targetKind: 'artist', catalogId: artist.uuid }}
        search={{
          label: `Search ${artist.name}`,
          onPress: () =>
            router.push({
              pathname: `/relisten/tabs/${group}/[artistUuid]/search`,
              params: { artistUuid: artist.uuid },
            }),
        }}
        share={{ label: `Share ${artist.name}`, onPress: () => shareArtist(artist) }}
      />
      {artistPageLayout(artist.showCount) === 'compact' ? (
        <CompactArtistPage artist={artist} />
      ) : (
        <YearsArtistPage artist={artist} />
      )}
    </>
  );
}

function shareArtist(artist: Artist) {
  const url = `https://relisten.net/${artist.slug}`;
  // iOS shares the URL alongside the text, so receiving apps can preview it.
  void Share.share({
    message: `Check out ${artist.name} on Relisten${Platform.OS === 'ios' ? '' : `: ${url}`}`,
    url,
  });
}

function YearsArtistPage({ artist }: { artist: Artist }) {
  const results = useYears(artist.uuid);

  return (
    <RefreshContextProvider networkBackedResults={results}>
      <DisappearingHeaderScreen
        ScrollableComponent={YearsListContainer}
        artist={artist}
        years={results.data}
        isLoading={results.isNetworkLoading}
        filterOptions={{
          persistence: { key: ['artists', artist.uuid, 'years'].join('/') },
          default: {
            persistenceKey: YearFilterKey.Year,
            sortDirection: SortDirection.Ascending,
            active: true,
          },
        }}
      />
    </RefreshContextProvider>
  );
}
