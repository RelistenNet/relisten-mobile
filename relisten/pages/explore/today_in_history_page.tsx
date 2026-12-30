import { RefreshContextProvider } from '@/relisten/components/refresh_context';
import { SortDirection } from '@/relisten/components/filtering/filters';
import { ShowFilterKey, ShowListContainer, useShowFilters } from '@/relisten/components/shows_list';
import { useTodayShows } from '@/relisten/realm/models/shows/today_shows_repo';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';

/**
 * Every show from this date as one list, most popular first, with the show
 * list's sorts and search. Grouping by artist would keep a popular show under
 * a quiet artist's name below the fold, so the list isn't grouped.
 */
export default function TodayInHistoryPage() {
  const { artistUuid, artistName } = useLocalSearchParams<{
    artistUuid?: string;
    artistName?: string;
  }>();
  const todayShows = useTodayShows(artistUuid ? [artistUuid] : undefined);
  const showFilters = useShowFilters();
  const data = useMemo(() => [{ data: [...todayShows.data] }], [todayShows.data]);

  return (
    <RefreshContextProvider networkBackedResults={todayShows}>
      {artistName && <Stack.Screen options={{ title: `${artistName} on This Day` }} />}
      <ShowListContainer
        data={data}
        filterOptions={{
          persistence: { key: 'explore/today/popular' },
          default: {
            persistenceKey: ShowFilterKey.Popular,
            sortDirection: SortDirection.Descending,
            active: true,
          },
        }}
        filters={showFilters}
        showArtist
        nonIdealState={{
          noData: {
            title: 'No shows on this date',
            description: artistName
              ? `No ${artistName} shows on this date.`
              : 'No artist on Relisten played a show on this date.',
          },
        }}
      />
    </RefreshContextProvider>
  );
}
