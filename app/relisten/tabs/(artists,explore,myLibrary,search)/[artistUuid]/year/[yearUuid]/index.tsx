import Plur from '@/relisten/components/plur';
import { RefreshContextProvider } from '@/relisten/components/refresh_context';
import { YearHeader } from '@/relisten/components/year_header';
import { DisappearingHeaderScreen } from '@/relisten/components/screens/disappearing_title_screen';
import { ShowListContainer } from '@/relisten/components/shows_list';
import { useArtistYearShows } from '@/relisten/realm/models/year_repo';
import { useLocalSearchParams, useNavigation } from 'expo-router';
import { useEffect, useMemo } from 'react';
import { View } from 'react-native';

export default function Page() {
  const navigation = useNavigation();
  const { artistUuid, yearUuid, offlineFilter } = useLocalSearchParams();

  const results = useArtistYearShows(artistUuid as string, yearUuid as string);
  const {
    data: {
      yearShows: { year, shows },
    },
  } = results;

  useEffect(() => {
    navigation.setOptions({
      title: year?.year,
    });
  }, [year]);

  const data = useMemo(() => {
    return [{ data: [...shows] }];
  }, [shows]);

  return (
    <View style={{ flex: 1, width: '100%' }}>
      <RefreshContextProvider networkBackedResults={results}>
        <DisappearingHeaderScreen
          ScrollableComponent={ShowListContainer}
          initiallyOffline={offlineFilter === '1'}
          isLoading={results.isNetworkLoading}
          ListHeaderComponent={
            <YearHeader
              year={year?.year}
              shows={year?.showCount}
              secondaryCount={<Plur word="tape" count={year?.sourceCount} />}
            />
          }
          data={data}
          filterOptions={{
            persistence: { key: ['artists', artistUuid, 'years', 'shows'].join('/') },
          }}
        />
      </RefreshContextProvider>
    </View>
  );
}
