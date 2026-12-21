import { SortDirection } from '@/relisten/components/filtering/filters';
import { RefreshContextProvider } from '@/relisten/components/refresh_context';
import { RelistenText } from '@/relisten/components/relisten_text';
import { DisappearingHeaderScreen } from '@/relisten/components/screens/disappearing_title_screen';
import { ShowFilterKey, ShowListContainer } from '@/relisten/components/shows_list';
import { useRankedShows } from '@/relisten/realm/models/shows/ranked_shows_repo';
import { useLocalSearchParams, useNavigation } from 'expo-router';
import { useEffect, useMemo } from 'react';

export default function Page() {
  const navigation = useNavigation();
  const { artistUuid } = useLocalSearchParams();
  const results = useRankedShows(artistUuid as string, 'top');

  useEffect(() => {
    navigation.setOptions({
      title: 'Top Shows',
    });
  }, []);

  const shows = useMemo(() => [{ data: results.data }], [results.data]);

  return (
    <RefreshContextProvider networkBackedResults={results}>
      <DisappearingHeaderScreen
        ScrollableComponent={ShowListContainer}
        ListHeaderComponent={<ShowHeader />}
        data={shows}
        filterOptions={{
          default: {
            persistenceKey: ShowFilterKey.Rating,
            active: true,
            sortDirection: SortDirection.Descending,
          },
          persistence: { key: ['artists', artistUuid, 'rated'].join('/') },
        }}
        hideFilterBar={false}
      />
    </RefreshContextProvider>
  );
}

const ShowHeader = () => {
  return (
    <>
      <RelistenText className="w-full py-2 text-center text-4xl font-bold text-white">
        Top Shows
      </RelistenText>
    </>
  );
};
