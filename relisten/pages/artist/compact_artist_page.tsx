import { useLocalSearchParams } from 'expo-router';
import { RefreshContextProvider } from '@/relisten/components/refresh_context';
import { DisappearingHeaderScreen } from '@/relisten/components/screens/disappearing_title_screen';
import { ShowListContainer } from '@/relisten/components/shows_list';
import { groupShowsByYear } from '@/relisten/pages/artist/artist_page_layout';
import { YearsHeader } from '@/relisten/pages/artist/years_header';
import { Artist } from '@/relisten/realm/models/artist';
import { useArtistShows } from '@/relisten/realm/models/shows/artist_shows_repo';
import { useMemo } from 'react';

/** A small artist's shows on one page, grouped by year, instead of a year list. */
export function CompactArtistPage({ artist }: { artist: Artist }) {
  const { offlineFilter } = useLocalSearchParams();
  const results = useArtistShows(artist.uuid);
  const sections = useMemo(() => groupShowsByYear(results.data), [results.data]);

  return (
    <RefreshContextProvider networkBackedResults={results}>
      <DisappearingHeaderScreen
        ScrollableComponent={ShowListContainer}
        ListHeaderComponent={<YearsHeader artist={artist} />}
        data={sections}
        yearSections
        initiallyOffline={offlineFilter === '1'}
        isLoading={results.isNetworkLoading}
        filterOptions={{ persistence: { key: ['artists', artist.uuid, 'shows'].join('/') } }}
      />
    </RefreshContextProvider>
  );
}
