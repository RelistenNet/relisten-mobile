import { Redirect } from 'expo-router';
import { useEffect, useSyncExternalStore, type ComponentType } from 'react';
import { useAccountScope } from '@/relisten/accounts/account_context';
import { sharedStatsigClient } from '@/relisten/events';

export { withoutPlaylistActions } from '@/relisten/feature_gates/playlist_menu_actions';

/**
 * Playlists are being rolled out behind the Statsig gate `playlists`. Add a
 * Relisten account ID to the gate in the Statsig console to turn playlists on
 * for that account; signed-out listeners never pass a user-ID rule.
 *
 * TestFlight builds report Statsig's `staging` environment tier and App Store
 * builds `production` (see `statsigEnvironmentTier`), so a gate rule on the
 * staging tier turns playlists on by default in TestFlight while the App Store
 * build stays off, and turning that rule down tests playlists off in
 * TestFlight.
 *
 * The gate only hides playlists. Sync, purge and playback recovery keep
 * running whether it is on or off, so a listener moved out of the gate loses
 * nothing and sees their playlists again when it opens.
 */
export const PLAYLISTS_GATE = 'playlists';

/**
 * Whether this listener sees playlists: tabs, sections, menu items, sheets
 * and shared links. False until Statsig has values (cached from the last
 * launch, or fetched), so playlists never flash in for someone outside the
 * gate.
 */
export function usePlaylistsEnabled(): boolean {
  return usePlaylistsGate() === 'on';
}

/**
 * 'loading' until Statsig has values for this launch. Screens a link can open
 * directly wait through it rather than treat it as off.
 */
export function usePlaylistsGate(): 'loading' | 'on' | 'off' {
  return useSyncExternalStore(subscribeToGateValues, readPlaylistsGateState, () => 'loading');
}

/**
 * Wraps a playlist route so a link or a stale navigation call can't open it
 * while the gate is off: it renders nothing while the gate loads and goes
 * home when it's off. Shared-playlist links reach these routes this way too.
 */
export function playlistsGatedRoute<Props extends object>(Screen: ComponentType<Props>) {
  function PlaylistsGatedRoute(props: Props) {
    const gate = usePlaylistsGate();
    if (gate === 'loading') {
      return null;
    }
    if (gate === 'off') {
      return <Redirect href="/" />;
    }
    return <Screen {...props} />;
  }
  PlaylistsGatedRoute.displayName = `PlaylistsGated(${Screen.displayName ?? Screen.name})`;
  return PlaylistsGatedRoute;
}

/** What an account syncs, for copy: "favorites and playlists", or "favorites" while gated off. */
export function useSyncedLibraryDescription(): string {
  return usePlaylistsEnabled() ? 'favorites and playlists' : 'favorites';
}

/** Outside React, for code paths such as deep-link handling. */
export function playlistsEnabled(): boolean {
  return readPlaylistsGate();
}

function readPlaylistsGate(): boolean {
  return sharedStatsigClient().checkGate(PLAYLISTS_GATE);
}

function readPlaylistsGateState(): 'loading' | 'on' | 'off' {
  if (sharedStatsigClient().loadingStatus !== 'Ready') {
    return 'loading';
  }
  return readPlaylistsGate() ? 'on' : 'off';
}

function subscribeToGateValues(onChange: () => void): () => void {
  const client = sharedStatsigClient();
  client.on('values_updated', onChange);
  return () => client.off('values_updated', onChange);
}

/**
 * Tells Statsig which account is signed in, so user-ID rules apply. Mounted
 * once inside the account provider; signing in, out or switching accounts
 * refetches the gate values for the new user.
 */
export function StatsigUserSync() {
  const { isAuthenticated, userId } = useAccountScope();
  const statsigUserId = isAuthenticated ? userId : null;

  useEffect(() => {
    void sharedStatsigClient().updateUserAsync(statsigUserId ? { userID: statsigUserId } : {});
  }, [statsigUserId]);

  return null;
}
