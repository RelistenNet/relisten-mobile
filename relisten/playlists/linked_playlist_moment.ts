import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { showToast } from '@/relisten/components/toast';
import { useRelistenPlayer } from '@/relisten/player/relisten_player_hooks';
import { playEntryAt, playPlaylist } from '@/relisten/playlists/playlist_playback';
import type { PlaylistRowGroup } from '@/relisten/playlists/playlist_hooks';
import { rangeSeconds } from '@/relisten/playlists/playlist_ranges';
import {
  playlistMoment,
  type PlaylistMoment,
} from '@/relisten/playlists/sharing/shared_playlist_link';
import type { PlaylistScrollAnchor } from '@/relisten/playlists/ui/playlist_rows';
import { AutoplayDeepLinkToTrackSetting } from '@/relisten/realm/models/user_settings';
import { useUserSettings } from '@/relisten/realm/models/user_settings_repo';
import { useShouldQueueOnlyDownloadedTracks } from '@/relisten/util/netinfo';
import { parseTimeParam } from '@/relisten/util/track_link';

/** The `entry` and `t` a playlist screen was opened with, to pass on through a redirect. */
export function useLinkedPlaylistMomentParams(): PlaylistMoment | undefined {
  const { entry, t } = useLocalSearchParams<{ entry?: string; t?: string }>();
  return playlistMoment({ entry, t });
}

/** The row an entry is in, and its group's segment. */
function findEntry(groups: PlaylistRowGroup[], entryId: string) {
  for (const group of groups) {
    const row = group.entries.find((row) => row.entry.entryId === entryId);
    if (row) return { row, segmentId: group.segment.segmentId };
  }
  return undefined;
}

/**
 * Plays the moment a playlist link names (`?entry=…&t=…`): the playlist is
 * queued from that entry and starts at that time, as a guide's timestamp
 * link would. It waits for the entry's track to load, plays once, and only
 * when the listener lets links autoplay. Returns the entry's row, for the
 * list to open at.
 */
export function useLinkedPlaylistMoment(
  playlistId: string,
  groups: PlaylistRowGroup[],
  enabled = true
): PlaylistScrollAnchor | null {
  const moment = useLinkedPlaylistMomentParams();
  const entryId = moment?.entry;
  const t = moment?.t;
  const router = useRouter();
  const player = useRelistenPlayer();
  const canStream = !useShouldQueueOnlyDownloadedTracks();
  const settings = useUserSettings();
  const handled = useRef<string | null>(null);
  const found = entryId ? findEntry(groups, entryId) : undefined;
  // Groups change as tracks load and download; the effect waits on the row's status.
  const status = found?.row.status;

  useEffect(() => {
    if (!enabled || !playlistId || !entryId || !status) return;
    const key = `${playlistId} ${entryId} ${t ?? ''}`;
    if (handled.current === key || status === 'loading') return;
    handled.current = key;
    // Coming back to the screen later mustn't jump playback back to the moment.
    router.setParams({ entry: undefined, t: undefined });
    const autoplay =
      settings.autoplayDeepLinkToTrackWithDefault() === AutoplayDeepLinkToTrackSetting.PlayTrack;
    const row = findEntry(groups, entryId)?.row;
    if (!autoplay || !row || status !== 'playable') return;

    const duration = row.sourceTrack?.duration ?? undefined;
    const seconds = parseTimeParam(t) ?? rangeSeconds(row.entry, duration).start;
    // A time outside the entry's clip (it was trimmed since) starts the clip instead.
    if (
      !playEntryAt(player, playlistId, groups, canStream, entryId, seconds) &&
      !playPlaylist(player, playlistId, groups, canStream, entryId)
    ) {
      showToast(
        canStream ? 'That track isn’t available right now.' : 'That track isn’t downloaded.'
      );
    }
  }, [enabled, playlistId, entryId, t, status, groups, player, canStream, settings, router]);

  return found && entryId ? { segmentId: found.segmentId, entryId } : null;
}
