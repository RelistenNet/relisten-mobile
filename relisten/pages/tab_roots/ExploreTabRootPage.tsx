import { NonIdealState } from '@/relisten/components/non_ideal_state';
import { LiveSection } from '@/relisten/pages/explore/live_section';
import { PopularPlaylistsSection } from '@/relisten/pages/explore/popular_playlists_section';
import { RandomShowSection } from '@/relisten/pages/explore/random_show_section';
import { TodayInHistorySection } from '@/relisten/pages/explore/today_in_history_section';
import { usePlayerBottomScrollViewProps } from '@/relisten/player/ui/player_bar_layout';
import { useShouldMakeNetworkRequests } from '@/relisten/util/netinfo';
import { useRouter } from 'expo-router';
import { ScrollView, View } from 'react-native';

/**
 * Explore previews what's happening across Relisten. A feed section hides
 * when it has nothing to show, whether the request failed or came back empty,
 * so one outage never blanks the tab. Everything opened here stays in the
 * Explore stack. Offline uses the same rule as the rest of the app's network
 * requests: Always Offline or no network at all.
 */
export default function ExploreTabRootPage() {
  const scrollProps = usePlayerBottomScrollViewProps({});
  const online = useShouldMakeNetworkRequests();

  return (
    <ScrollView {...scrollProps}>
      <View className="pt-2">
        {online ? (
          <>
            <TodayInHistorySection />
            <PopularPlaylistsSection />
            <LiveSection />
            <RandomShowSection />
          </>
        ) : (
          <ExploreOffline />
        )}
      </View>
    </ScrollView>
  );
}

/** Every Explore feed is online, so point to what plays without a connection. */
function ExploreOffline() {
  const router = useRouter();

  return (
    <NonIdealState
      icon="cloud-off"
      title="You're offline"
      description="Explore needs a connection. Your downloaded shows are in Library."
      actionText="Open Downloads"
      onAction={() => router.navigate('/relisten/tabs/(myLibrary)/downloaded')}
    />
  );
}
