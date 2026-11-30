import { useNetInfo } from '@react-native-community/netinfo';
import { useUserSettings } from '@/relisten/realm/models/user_settings_repo';
import { OfflineModeSetting } from '@/relisten/realm/models/user_settings';
import type { SourceTrack } from '@/relisten/realm/models/source_track';

/**
 * Whether to call the network at all: false for Always Offline or no network.
 * Reachability isn't checked (the app turns NetInfo's probes off), so screens
 * handle a failed request themselves.
 */
export function useShouldMakeNetworkRequests(): boolean {
  const { type } = useNetInfo();
  const userSettings = useUserSettings();

  if (userSettings.offlineModeWithDefault() === OfflineModeSetting.AlwaysOffline) {
    return false;
  }

  return type != 'none';
}

/**
 * Whether playback should skip tracks that aren't downloaded because streaming
 * them would fail: the same rule as network requests. It can't detect a
 * network without internet, such as unpaid in-flight Wi-Fi, because the app
 * turns NetInfo's reachability probes off (app/_layout.tsx), so on iOS
 * `isInternetReachable` reads false even on a working connection.
 */
export function useShouldQueueOnlyDownloadedTracks(): boolean {
  return !useShouldMakeNetworkRequests();
}

/** Whether a track can join the queue under that rule. */
export function isQueueableTrack(track: SourceTrack, downloadedOnly: boolean) {
  return !downloadedOnly || track.offlineInfo?.isPlayableOffline() === true;
}
