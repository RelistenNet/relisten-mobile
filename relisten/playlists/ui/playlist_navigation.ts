import { encodePlaylistTracks, type TrackToAdd } from '../track_groups';
import type { useRouter } from 'expo-router';
import type { RelistenTabGroupSegment } from '@/relisten/util/routes';

type Router = ReturnType<typeof useRouter>;

/**
 * Opens the add-to-playlist sheet. With `linkable`, tracks from one show can be
 * linked where they play back to back; the sheet offers that as a switch.
 */
export function openAddToPlaylist(
  router: Router,
  tracks: TrackToAdd[],
  options: { linkable: boolean }
) {
  router.push({
    pathname: '/relisten/add-to-playlist',
    params: {
      tracks: encodePlaylistTracks(tracks),
      linkable: options.linkable ? '1' : '0',
    },
  });
}

/** Opens the same sheet with nothing to add, which goes straight to naming a new playlist. */
export function openNewPlaylist(router: Router) {
  router.push({ pathname: '/relisten/add-to-playlist', params: { tracks: '', linkable: '0' } });
}

export function openPlaylist(
  router: Router,
  playlistId: string,
  groupSegment: RelistenTabGroupSegment = '(myLibrary)'
) {
  router.push({
    pathname: `/relisten/tabs/${groupSegment}/playlists/[playlistId]`,
    params: { playlistId },
  });
}

/**
 * Brings the listener to a playlist from a toast. The full player is an
 * overlay above every screen, so it closes first; and if that playlist is
 * already the screen underneath, it is shown rather than pushed again.
 */
export function showPlaylist(
  router: Router,
  playlistId: string,
  player: { isOpen: boolean; close: (afterClose: () => void) => void }
) {
  const navigate = () =>
    router.navigate({
      pathname: '/relisten/tabs/(myLibrary)/playlists/[playlistId]',
      params: { playlistId },
    });
  if (player.isOpen) {
    player.close(navigate);
  } else {
    navigate();
  }
}

/**
 * Opens Add Tracks for a playlist. `tab` is the tab the playlist is in, where
 * the sheet's Open full page pushes.
 */
export function openAddTracks(router: Router, playlistId: string, tab: RelistenTabGroupSegment) {
  router.push({ pathname: '/relisten/add-tracks', params: { playlistId, tab } });
}
