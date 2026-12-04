import { FavoriteObjectButton } from '@/relisten/components/favorite_icon_button';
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
import { useFavorite } from '@/relisten/library/favorite_hooks';
import { useYears } from '@/relisten/realm/models/year_repo';
import { useLocalSearchParams, useNavigation } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { useEffect } from 'react';
import { ActivityIndicator, Platform, Share, TouchableOpacity, View } from 'react-native';

export default function Page() {
  const navigation = useNavigation();
  const { artistUuid } = useLocalSearchParams();
  const artistResults = useArtist(String(artistUuid));
  const artist = artistResults.data;

  const favorite = useFavorite('artist', String(artistUuid));

  useEffect(() => {
    navigation.setOptions({
      title: artist?.name,
      // iOS draws these as native bar buttons, sized and spaced like the
      // system's; headerRight is the Android header.
      unstable_headerRightItems: () =>
        artist
          ? [
              {
                type: 'button',
                label: 'Share',
                accessibilityLabel: `Share ${artist.name}`,
                icon: { type: 'sfSymbol', name: 'square.and.arrow.up' },
                onPress: () => shareArtist(artist),
              },
              {
                type: 'button',
                label: favorite.isFavorite ? 'Remove from My Library' : 'Add to My Library',
                icon: { type: 'sfSymbol', name: favorite.isFavorite ? 'heart.fill' : 'heart' },
                tintColor: favorite.isFavorite ? '#dc2625' : undefined,
                onPress: favorite.toggleFavorite,
              },
            ]
          : [],
      headerRight: () =>
        artist && (
          <View className="flex-row items-center">
            <TouchableOpacity
              accessibilityLabel={`Share ${artist.name}`}
              accessibilityRole="button"
              hitSlop={8}
              className="p-2"
              onPress={() => shareArtist(artist)}
            >
              <MaterialIcons name="share" size={18} color="#93a1b8" />
            </TouchableOpacity>
            <FavoriteObjectButton object={artist} className="p-2" />
          </View>
        ),
    });
  }, [artist, favorite.isFavorite, favorite.toggleFavorite, navigation]);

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

  return artistPageLayout(artist.showCount) === 'compact' ? (
    <CompactArtistPage artist={artist} />
  ) : (
    <YearsArtistPage artist={artist} />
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
