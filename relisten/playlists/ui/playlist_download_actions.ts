import { confirmDestructiveAction } from '@/relisten/components/menus/confirm_destructive_action';
import { DownloadManager } from '@/relisten/offline/download_manager';
import type { PlaylistRowGroup } from '@/relisten/playlists/playlist_hooks';
import { log } from '@/relisten/util/logging';
import { useRef, useState } from 'react';

/**
 * Remove All Downloads for a playlist, as a show's menu offers. A track's file
 * belongs to its recording, not the playlist, so this also removes it from the
 * show it came from; the confirmation says so.
 */
export function useRemovePlaylistDownloads(groups: PlaylistRowGroup[]) {
  const [removing, setRemoving] = useState(false);
  // A second tap while the first removal runs must not start another.
  const removingRef = useRef(false);
  const downloadedTracks = groups.flatMap((group) =>
    group.entries.flatMap((row) => (row.sourceTrack?.offlineInfo ? [row.sourceTrack] : []))
  );

  const removeDownloads = async () => {
    if (removingRef.current) {
      return;
    }

    removingRef.current = true;
    setRemoving(true);

    await DownloadManager.SHARED_INSTANCE.removeDownloads(downloadedTracks).catch((error) => {
      log.warn('Unable to remove playlist downloads', error);
    });

    removingRef.current = false;
    setRemoving(false);
  };

  return {
    removing,
    canRemove: downloadedTracks.length > 0 && !removing,
    confirmRemove: () =>
      confirmDestructiveAction({
        title: 'Remove All Downloads?',
        message:
          'Downloaded tracks in this playlist will be removed from this phone, including from the shows they belong to. You will need an internet connection to play them again.',
        confirmLabel: 'Remove Downloads',
        onConfirm: removeDownloads,
      }),
  };
}
