import { useNetInfo } from '@react-native-community/netinfo';
import { useUserSettings } from '@/relisten/realm/models/user_settings_repo';
import { OfflineModeSetting } from '@/relisten/realm/models/user_settings';

export function useShouldMakeNetworkRequests(): boolean {
  const { type } = useNetInfo();
  const userSettings = useUserSettings();

  if (userSettings.offlineModeWithDefault() === OfflineModeSetting.AlwaysOffline) {
    return false;
  }

  return type != 'none';
}

/**
 * Whether playback should skip tracks that aren't downloaded, because streaming
 * them would fail. That is Always Offline, no network at all, or a network
 * NetInfo has confirmed can't reach the internet, such as unpaid in-flight
 * Wi-Fi. Reachability is null until NetInfo's first check, and that counts as
 * online so a cold start doesn't hide every streamed track.
 */
export function queuesDownloadedTracksOnly(
  network: { type: string; isInternetReachable: boolean | null },
  offlineMode: OfflineModeSetting
): boolean {
  return (
    offlineMode === OfflineModeSetting.AlwaysOffline ||
    network.type === 'none' ||
    network.isInternetReachable === false
  );
}

export function useQueuesDownloadedTracksOnly(): boolean {
  const network = useNetInfo();
  const userSettings = useUserSettings();

  return queuesDownloadedTracksOnly(network, userSettings.offlineModeWithDefault());
}
