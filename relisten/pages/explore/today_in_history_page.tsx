import { RefreshContextProvider } from '@/relisten/components/refresh_context';
import { RelistenSectionData } from '@/relisten/components/relisten_section_list';
import { ShowListContainer, useShowFilters } from '@/relisten/components/shows_list';
import { Show } from '@/relisten/realm/models/show';
import { useTodayShows } from '@/relisten/realm/models/shows/today_shows_repo';
import { aggregateBy } from '@/relisten/util/group_by';
import { useMemo } from 'react';

/** Every show from this date, grouped by artist, with the show list's sorts and search. */
export default function TodayInHistoryPage() {
  const todayShows = useTodayShows();
  const showFilters = useShowFilters();

  const showsByArtist = useMemo<RelistenSectionData<Show>>(() => {
    const byArtistUuid = aggregateBy([...todayShows.data], (show) => show.artistUuid);

    return Object.values(byArtistUuid)
      .sort((a, b) => a[0].artist.sortName.localeCompare(b[0].artist.sortName))
      .map((shows) => ({ sectionTitle: shows[0].artist.name, data: shows }));
  }, [todayShows.data]);

  return (
    <RefreshContextProvider networkBackedResults={todayShows}>
      <ShowListContainer
        data={showsByArtist}
        filterOptions={{ persistence: { key: 'explore/today/shows' } }}
        filters={showFilters}
        nonIdealState={{
          noData: {
            title: 'No shows on this date',
            description: 'No artist on Relisten played a show on this date.',
          },
        }}
      />
    </RefreshContextProvider>
  );
}
