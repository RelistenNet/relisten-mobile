import { useCallback } from 'react';
import { Alert, Platform, Share } from 'react-native';
import { useRelistenApi } from '@/relisten/api/context';
import { useRealm } from '@/relisten/realm/schema';
import { trackShareLink } from '@/relisten/realm/track_links';
import type { SourceTrack } from '@/relisten/realm/models/source_track';
import { useShouldMakeNetworkRequests } from '@/relisten/util/netinfo';

export function useShareTrack() {
  const realm = useRealm();
  const { apiClient } = useRelistenApi();
  const online = useShouldMakeNetworkRequests();
  return useCallback(
    async (track: SourceTrack) => {
      const recording = `${track.artist.name} (${track.show.displayDate})`;
      const description = `${track.title} (${track.humanizedDuration}) by ${recording}`;
      const { exact, url } = await trackShareLink(realm, online ? apiClient : null, track);
      const message = `Check out ${exact ? description : recording} on @relistenapp`;
      const share = () => {
        void Share.share({
          message: Platform.OS === 'ios' ? message : `${message}: ${url}`,
          url,
        }).catch(() => Alert.alert('Unable to share this link'));
      };
      if (exact) return share();
      Alert.alert('Track link unavailable', 'Share the whole recording instead?', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Share Recording', onPress: share },
      ]);
    },
    [realm, apiClient, online]
  );
}
