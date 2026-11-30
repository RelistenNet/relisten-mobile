import Flex from '@/relisten/components/flex';
import { ShowCard, ShowCardLoader } from '@/relisten/components/show_card';
import { ExploreSectionHeader } from '@/relisten/pages/explore/explore_section_header';
import { rankTodayShows } from '@/relisten/pages/explore/today_ranking';
import { useTodayShows } from '@/relisten/realm/models/shows/today_shows_repo';
import { useMemo } from 'react';
import { ScrollView, View } from 'react-native';

const TRAY_SIZE = 15;

/**
 * The most-played shows from this date across every artist. The Artists tab
 * already shows today's shows for favorite artists; this is the whole catalog.
 */
export function TodayInHistorySection() {
  const todayShows = useTodayShows();
  const topShows = useMemo(() => rankTodayShows(todayShows.data, TRAY_SIZE), [todayShows.data]);
  const isLoading = todayShows.isNetworkLoading && topShows.length === 0;

  if (!isLoading && topShows.length === 0) {
    return null;
  }

  return (
    <View>
      <ExploreSectionHeader
        title="Today in History"
        seeAll={{ pathname: '/relisten/tabs/(explore)/today' }}
      />
      <ScrollView horizontal className="py-2 pl-3">
        <Flex>
          {isLoading ? (
            <ShowCardLoader showArtist showVenue />
          ) : (
            topShows.map((show) => <ShowCard show={show} key={show.uuid} root="explore" />)
          )}
        </Flex>
      </ScrollView>
    </View>
  );
}
