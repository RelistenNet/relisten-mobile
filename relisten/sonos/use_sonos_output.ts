import { randomUUID } from 'expo-crypto';
import { openAuthSessionAsync } from 'expo-web-browser';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState } from 'react-native';
import {
  useAccount,
  useAccountsApiClient,
  useAccountScope,
  useAccountScopeSource,
} from '@/relisten/accounts/account_context';
import { playbackSource, PlaybackSource } from '@/relisten/player/shared_state';
import { useRelistenPlayer } from '@/relisten/player/relisten_player_hooks';
import { useRelistenPlayerCurrentTrack } from '@/relisten/player/relisten_player_queue_hooks';
import {
  beginSonosConnect,
  fetchSonosGroups,
  fetchSonosLinked,
  isSonosUnavailable,
  needsSonosReconnect,
  SONOS_CALLBACK_URL,
  type SonosGroup,
} from './sonos_api';
import { handoffNeedsReconnect, handoffRequest, type SonosHandoffOutcome } from './sonos_handoff';
import { sonosRoom, useSonosHandoffInFlight } from './sonos_room_store';
import type { SonosPlayback } from './sonos_playback';
import { fetchJoinablePlayback } from './sonos_playback_api';
import { sonosSession } from './sonos_session';

/**
 * What the Play on sheet can show for Sonos:
 * - `signedOut`: Sonos links to an account, so the listener signs in first.
 * - `unavailable`: this server offers no Sonos integration; the section hides.
 * - `notLinked`: the account isn't linked; the sheet offers Connect Sonos.
 * - `linked`: rooms are listed (or still loading, or failed to load).
 */
export type SonosConnection =
  | { kind: 'loading' }
  | { kind: 'signedOut' }
  | { kind: 'unavailable' }
  | { kind: 'notLinked' }
  | { kind: 'linked'; groups: SonosGroup[] | undefined; queues?: SonosPlayback[] }
  | { kind: 'error'; message: string };

/**
 * A room's handoff as the sheet shows it: still connecting (from any sheet
 * this run, since the store holds it), or how the one started here ended.
 */
export type SonosHandoffState =
  | { groupId: string; phase: 'connecting' }
  | { groupId: string; phase: 'done'; outcome: SonosHandoffOutcome };

/**
 * Sonos for the Play on sheet. It reads the account's link and rooms when the
 * sheet opens and again when the app returns to the foreground, which is how
 * it notices a link finished in the browser.
 */
export function useSonosOutput() {
  const account = useAccount();
  const api = useAccountsApiClient();
  const scope = useAccountScopeSource();
  const capture = useAccountScope();
  const player = useRelistenPlayer();
  const currentTrack = useRelistenPlayerCurrentTrack();
  const signedIn = account.status === 'signedIn';
  const [connection, setConnection] = useState<SonosConnection>({ kind: 'loading' });
  const inFlight = useSonosHandoffInFlight();
  const [finished, setFinished] = useState<SonosHandoffState>();
  const mounted = useRef(true);
  const latestRefresh = useRef(0);
  const [joining, setJoining] = useState<string>();

  const current = useCallback(() => mounted.current && scope.isCurrent(capture), [scope, capture]);

  const refresh = useCallback(async () => {
    const request = ++latestRefresh.current;
    const latest = () => current() && request === latestRefresh.current;
    if (!signedIn) {
      setConnection({ kind: 'signedOut' });
      return;
    }

    try {
      const linked = await fetchSonosLinked(api);
      if (!latest()) return;
      if (!linked) {
        setConnection({ kind: 'notLinked' });
        return;
      }
      setConnection((previous) =>
        previous.kind === 'linked' ? previous : { kind: 'linked', groups: undefined }
      );
      const [groups, queues] = await Promise.all([
        fetchSonosGroups(api),
        fetchJoinablePlayback(api).catch(() => undefined),
      ]);
      if (!latest()) return;
      void sonosRoom.refreshPlaybackAfterRoomList(groups);
      setConnection({ kind: 'linked', groups, queues });
    } catch (error) {
      if (!latest()) return;
      if (isSonosUnavailable(error)) {
        setConnection({ kind: 'unavailable' });
      } else if (needsSonosReconnect(error)) {
        setConnection({ kind: 'notLinked' });
      } else {
        setConnection({ kind: 'error', message: 'Couldn’t reach Sonos.' });
      }
    }
  }, [api, signedIn, current]);

  useEffect(() => {
    mounted.current = true;
    void refresh();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void refresh();
      }
    });
    return () => {
      mounted.current = false;
      latestRefresh.current++;
      subscription.remove();
    };
  }, [refresh]);

  /** Opens Sonos sign-in in the browser; the link shows up when the app returns. */
  const connect = useCallback(async () => {
    try {
      await openAuthSessionAsync(await beginSonosConnect(api), SONOS_CALLBACK_URL);
      if (current()) {
        await refresh();
      }
    } catch {
      if (current()) setConnection({ kind: 'error', message: 'Couldn’t start connecting Sonos.' });
    }
  }, [api, refresh, current]);

  /**
   * Moves the queue to `group` (`SonosSession.moveQueueToRoom`, which also
   * decides whether the phone plays again) and shows how it went. Nothing
   * happens while another handoff is still settling.
   */
  const playOn = useCallback(
    async (group: SonosGroup) => {
      // A sheet rendered for an earlier account can't start a handoff for this one.
      if (!current() || !capture.isAuthenticated || sonosRoom.getHandoffInFlight()) {
        return;
      }
      const request = handoffRequest({
        requestId: randomUUID(),
        groupId: group.id,
        tracks: player.queue.orderedTracks,
        currentIdentifier: player.queue.currentTrack?.identifier,
        positionSeconds: player.progress?.elapsed ?? 0,
      });
      if (!request) {
        return;
      }

      setFinished(undefined);

      // Once the room takes the queue, the store controls it and the session
      // routes the player there, so this phone's controls reach the room.
      const outcome = await sonosSession.moveQueueToRoom(request, group.name);
      if (!current()) {
        return;
      }
      if (handoffNeedsReconnect(outcome)) {
        setConnection({ kind: 'notLinked' });
      } else if (outcome.kind === 'uncertain' || outcome.kind === 'playing') {
        void refresh();
      }
      setFinished({ phase: 'done', groupId: group.id, outcome });
    },
    [capture, current, player, refresh]
  );

  const join = async (choice: SonosPlayback) => {
    if (!current() || !capture.isAuthenticated || joining) return;
    if (playbackSource.lastState() === PlaybackSource.Cast) {
      Alert.alert('Disconnect Chromecast before joining Sonos.');
      return;
    }
    setFinished(undefined);
    setJoining(choice.groupId);
    const joined = await sonosRoom.join(
      choice,
      () => current() && playbackSource.lastState() !== PlaybackSource.Cast
    );
    if (mounted.current) setJoining(undefined);
    if (!current()) return;
    if (!joined) {
      Alert.alert(
        'Could not join playback',
        'Check that this queue is still available in the room.'
      );
    }
    void refresh();
  };

  const hasQueue = currentTrack !== undefined;

  const handoff: SonosHandoffState | undefined = inFlight
    ? { groupId: inFlight.groupId, phase: 'connecting' }
    : finished;

  return {
    connection,
    handoff,
    hasQueue,
    refresh,
    connect,
    playOn,
    join,
    joining,
  };
}
