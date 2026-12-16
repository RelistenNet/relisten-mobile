import { RelistenBlue } from '@/relisten/relisten_blue';
import { useGroupSegment } from '@/relisten/util/routes';
import { Stack } from 'expo-router/stack';
import { Image, View } from 'react-native';
import { RelistenText } from '@/relisten/components/relisten_text';
import RelistenWhite from '@/assets/relisten_white.png';

export const unstable_settings = {
  anchor: 'index',
};

const TITLES = {
  '(artists)': 'Artists',
  '(explore)': 'Explore',
  '(myLibrary)': 'My Library',
  '(search)': 'Search',
};

export default function TabRootStackLayout() {
  const groupSegment = useGroupSegment();
  const currentTitle = TITLES[groupSegment ?? '(artists)'] ?? TITLES['(artists)'];

  return (
    <View className="flex-1">
      <Stack screenOptions={{ headerShadowVisible: false, freezeOnBlur: true }}>
        <Stack.Screen
          name="index"
          options={{
            title: currentTitle,
            headerTitleAlign: 'center',
            headerLargeTitle: false,
            headerStyle: {
              backgroundColor: RelistenBlue['950'],
            },
            headerTitle: () => {
              // Artists and Search show the logo; Search's bar sits under it.
              return groupSegment === '(artists)' || groupSegment === '(search)' ? (
                <Image
                  source={RelistenWhite}
                  onError={(error) => console.log('Image failed to load:', error.nativeEvent.error)}
                  style={{
                    width: '100%',
                    height: 32,
                    marginTop: 4,
                  }}
                  resizeMode="contain"
                />
              ) : (
                <RelistenText className="text-lg font-bold">{currentTitle}</RelistenText>
              );
            },
          }}
        />

        {/* My Library's own screens; the stack takes screens directly, not in fragments. */}
        {groupSegment === '(myLibrary)' && (
          <Stack.Screen name="account/index" options={{ title: 'Account' }} />
        )}
        {groupSegment === '(myLibrary)' && (
          <Stack.Screen name="account/username" options={{ title: 'Username' }} />
        )}

        {/* Explore's own screens. */}
        {groupSegment === '(explore)' && (
          <Stack.Screen name="today" options={{ title: 'Today in History' }} />
        )}
        {groupSegment === '(explore)' && <Stack.Screen name="live" options={{ title: 'Live' }} />}

        <Stack.Screen
          name="downloading"
          options={{
            title: 'Downloading',
          }}
        />
        <Stack.Screen name="[artistUuid]/search" options={{ title: 'Search' }} />
        <Stack.Screen name="all" options={{ title: 'All Artists' }} />
        <Stack.Screen name="collection/[collectionUuid]/index" options={{ title: '' }} />
        <Stack.Screen name="collection/[collectionUuid]/artists" options={{ title: 'Artists' }} />
        <Stack.Screen
          name="collection/[collectionUuid]/[year]"
          options={({ route }) => ({
            title: (route.params as { year: string }).year,
          })}
        />
        <Stack.Screen
          name="[artistUuid]/index"
          options={{
            title: '',
          }}
        />
        <Stack.Screen
          name="[artistUuid]/venues"
          options={{
            title: '',
          }}
        />
        <Stack.Screen
          name="[artistUuid]/venue/[venueUuid]/index"
          options={{
            title: '',
          }}
        />
        <Stack.Screen name="venues" options={{ title: 'Venues' }} />
        <Stack.Screen name="venue/[venueId]/index" options={{ title: '' }} />
        <Stack.Screen
          name="[artistUuid]/year/[yearUuid]/index"
          options={{
            title: '',
          }}
        />
        <Stack.Screen
          name="[artistUuid]/show/[showUuid]/source/[sourceUuid]/index"
          options={{
            title: '',
          }}
        />
        <Stack.Screen
          name="[artistUuid]/show/[showUuid]/sources/index"
          options={{
            title: '',
          }}
        />
        <Stack.Screen
          name="[artistUuid]/tour/[tourUuid]/index"
          options={{
            title: '',
          }}
        />
        <Stack.Screen name="[artistUuid]/song/[songUuid]/index" options={{ title: '' }} />
        <Stack.Screen name="[artistUuid]/song/[songUuid]/tracks" options={{ title: '' }} />
        <Stack.Screen name="history/tracks" options={{ title: 'My History' }} />
        <Stack.Screen name="playlists/index" options={{ title: 'Playlists' }} />
        <Stack.Screen name="playlists/[playlistId]" options={{ title: '' }} />
        {/* Named here so the header never shows the route's file path before the page sets a title. */}
        <Stack.Screen name="playlists/discover" options={{ title: 'Discover Playlists' }} />
        <Stack.Screen name="playlists/shared/[publicCode]" options={{ title: '' }} />
        <Stack.Screen name="playlists/recently-deleted" options={{ title: 'Recently Deleted' }} />
      </Stack>
    </View>
  );
}
