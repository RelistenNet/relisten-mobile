import { NonIdealState } from '@/relisten/components/non_ideal_state';
import { DeepCutsSection, LiveSection } from '@/relisten/pages/explore/live_section';
import { NewForYouSection } from '@/relisten/pages/explore/new_for_you_section';
import { useLiveListeners } from '@/relisten/pages/explore/use_live_listeners';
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
  // Live and Deep Cuts read the same summary, so it's fetched once here.
  const live = useLiveListeners();

  return (
    <ScrollView {...scrollProps}>
      <View className="pt-2">
        {online ? (
          <>
            <LiveSection live={live} />
            <NewForYouSection />
            <DeepCutsSection live={live} />
            <TodayInHistorySection />
            <PopularPlaylistsSection />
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
