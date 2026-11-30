import { RefreshContextProvider } from '@/relisten/components/refresh_context';
import { ShowFilterKey, ShowListContainer, useShowFilters } from '@/relisten/components/shows_list';
import { Artist } from '@/relisten/realm/models/artist';
import { useDownloadedShows } from '@/relisten/realm/models/artist_repo';
import { useObject } from '@/relisten/realm/schema';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';

/**
 * One artist's downloaded shows, in the same list as Library › Favorites ›
 * Shows. A show opens the normal show screen in the Library stack, which marks
 * the downloaded tracks. Nothing here limits playback to downloads: while the
 * device can stream, Play queues every track, and when it can't, the show
 * screen queues only downloaded ones (see useShouldQueueOnlyDownloadedTracks).
 */
export default function DownloadedArtistShowsPage() {
  const { artistUuid } = useLocalSearchParams<{ artistUuid: string }>();
  const artist = useObject(Artist, artistUuid);
  const showFilters = useShowFilters();
  const shows = useDownloadedShows(artistUuid);
  const data = useMemo(() => [{ data: [...shows] }], [shows]);

  return (
    <RefreshContextProvider>
      <Stack.Screen options={{ title: artist?.name ?? '' }} />
      <ShowListContainer
        data={data}
        filterOptions={{ persistence: { key: 'myLibrary/downloaded/shows' } }}
        // My Library is a global filter; left on elsewhere, it would hide
        // downloaded shows that aren't saved.
        filters={showFilters.filter((filter) => filter.persistenceKey !== ShowFilterKey.Library)}
        nonIdealState={{
          noData: {
            title: 'No downloaded shows',
            description: 'Downloaded shows by this artist will show up here.',
          },
        }}
      />
    </RefreshContextProvider>
  );
}
