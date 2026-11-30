import { RefreshContextProvider } from '@/relisten/components/refresh_context';
import { ShowListContainer, useShowFilters } from '@/relisten/components/shows_list';
import { Artist } from '@/relisten/realm/models/artist';
import { Show } from '@/relisten/realm/models/show';
import { filterForUser } from '@/relisten/realm/realm_filters';
import { useObject, useQuery } from '@/relisten/realm/schema';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';

/**
 * One artist's downloaded shows, in the same list as Library › Favorites ›
 * Shows. A show opens the normal show screen in the Library stack, which marks
 * the downloaded tracks.
 */
export default function DownloadedArtistShowsPage() {
  const { artistUuid } = useLocalSearchParams<{ artistUuid: string }>();
  const artist = useObject(Artist, artistUuid);
  const showFilters = useShowFilters();
  const shows = useQuery(
    Show,
    (rows) =>
      filterForUser(rows.filtered('artistUuid == $0', artistUuid), { isPlayableOffline: true }),
    [artistUuid]
  );
  const data = useMemo(() => [{ data: [...shows] }], [shows]);

  return (
    <RefreshContextProvider>
      <Stack.Screen options={{ title: artist?.name ?? '' }} />
      <ShowListContainer
        data={data}
        filterOptions={{ persistence: { key: 'myLibrary/downloaded/shows' } }}
        filters={showFilters}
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
