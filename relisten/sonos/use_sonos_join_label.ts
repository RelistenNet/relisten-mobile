import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useAccountScope, useAccountsApiClient } from '@/relisten/accounts/account_context';
import { useRelistenPlayerCurrentTrack } from '@/relisten/player/relisten_player_queue_hooks';
import { useShouldMakeNetworkRequests } from '@/relisten/util/netinfo';
import { fetchJoinablePlayback } from './sonos_playback_api';
import { useSonosRoomName } from './sonos_room_store';

/** With no local player to open Play On, offer the account's rooms in its place. */
export function useSonosJoinLabel() {
  const scope = useAccountScope();
  const api = useAccountsApiClient();
  const online = useShouldMakeNetworkRequests();
  const track = useRelistenPlayerCurrentTrack();
  const room = useSonosRoomName();
  const enabled = scope.isAuthenticated && online && !track && !room;
  const latest = useRef(0);
  const [result, setResult] = useState<{ generation: number; label: string }>();

  useEffect(() => {
    if (!enabled) {
      setResult(undefined);
      return;
    }
    const refresh = async () => {
      const request = ++latest.current;
      const queues = await fetchJoinablePlayback(api).catch(() => []);
      if (request !== latest.current) return;
      if (!queues.length) {
        setResult(undefined);
        return;
      }
      const label = queues.length === 1 ? queues[0].groupName : `${queues.length} rooms`;
      setResult({ generation: scope.generation, label });
    };
    void refresh();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refresh();
    });
    return () => {
      latest.current++;
      subscription.remove();
    };
  }, [api, enabled, scope]);

  return enabled && result?.generation === scope.generation ? result.label : undefined;
}
