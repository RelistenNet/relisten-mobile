import { NonIdealState } from '@/relisten/components/non_ideal_state';
import { usePlaylistsEnabled } from '@/relisten/feature_gates/playlists_gate';
import { showDownloadedMode } from '@/relisten/library/downloaded_mode';
import { DeepCutsSection, LiveSection } from '@/relisten/pages/explore/live_section';
import { useLiveListeners } from '@/relisten/pages/explore/use_live_listeners';
import { PopularPlaylistsSection } from '@/relisten/pages/explore/popular_playlists_section';
import { RandomShowMenu } from '@/relisten/pages/explore/random_show_menu';
import { RewindTray } from '@/relisten/rewind/rewind_entry';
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
  const playlistsEnabled = usePlaylistsEnabled();
  const scrollProps = usePlayerBottomScrollViewProps({});
  const online = useShouldMakeNetworkRequests();
  // Live and Deep Cuts read the same summary, so it's fetched once here.
  const live = useLiveListeners('preview');

  return (
    <ScrollView {...scrollProps}>
      {online && <RandomShowMenu />}
      <RewindTray />
      <View className="pt-2">
        {online ? (
          <>
            <LiveSection {...live} />
            <TodayInHistorySection />
            {playlistsEnabled && <PopularPlaylistsSection />}
            <DeepCutsSection {...live} />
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
      description="Explore needs a connection. Your downloaded shows are in My Library."
      actionText="Open Downloads"
      onAction={() => {
        showDownloadedMode();
        router.navigate('/relisten/tabs/(myLibrary)');
      }}
    />
  );
}
