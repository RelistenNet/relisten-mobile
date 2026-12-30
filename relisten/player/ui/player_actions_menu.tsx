import { MIN_RANGE_MS } from '@/relisten/playlists/playlist_operations';
import { showToast } from '@/relisten/components/toast';
import { nativeMenuIcons } from '@/relisten/components/menus/native_menu_icons';
import { NativeMenuView, type MenuAction } from '@/relisten/components/menus/native_menu_view';
import { audioAdjustmentNative } from '@/relisten/player/audio_adjustments/audio_adjustment_native';
import {
  type CurrentTrackNavigationActionId,
  useCurrentTrackNavigation,
} from '@/relisten/player/ui/current_track_navigation_menu';
import { useRelistenPlayer } from '@/relisten/player/relisten_player_hooks';
import { useRelistenPlayerCurrentTrack } from '@/relisten/player/relisten_player_queue_hooks';
import { shareNowPlayingImage } from '@/relisten/player/share_image/now_playing_share_image';
import { trackIdForSourceTrack } from '@/relisten/playlists/playlist_hooks';
import { openAddToPlaylist } from '@/relisten/playlists/ui/playlist_navigation';
import { router } from 'expo-router';
import { useCallback, useMemo, type ReactNode } from 'react';

const AUDIO_ADJUSTMENTS_ACTION_ID = 'audio-adjustments';
export const SHARE_IMAGE_ACTION_IDS = {
  withTimestamp: 'share-image-timestamp',
  track: 'share-image',
} as const;
const PLAYLIST_ACTION_IDS = {
  addTrack: 'add-track-to-playlist',
  addClip: 'add-clip-to-playlist',
  addQueue: 'add-queue-to-playlist',
} as const;
const SUPPORTS_AUDIO_ADJUSTMENTS = audioAdjustmentNative.capabilities().supported;

export type PlayerActionId =
  | CurrentTrackNavigationActionId
  | typeof AUDIO_ADJUSTMENTS_ACTION_ID
  | (typeof SHARE_IMAGE_ACTION_IDS)[keyof typeof SHARE_IMAGE_ACTION_IDS]
  | (typeof PLAYLIST_ACTION_IDS)[keyof typeof PLAYLIST_ACTION_IDS];

export function usePlayerActions() {
  const { actions: navigationActions, handleAction: handleNavigationAction } =
    useCurrentTrackNavigation();
  const player = useRelistenPlayer();
  const hasCurrentTrack = !!useRelistenPlayerCurrentTrack();
  const actions = useMemo<MenuAction[]>(
    () => [
      ...(hasCurrentTrack
        ? [
            {
              id: 'share',
              title: 'Share',
              displayInline: true,
              subactions: [
                {
                  id: SHARE_IMAGE_ACTION_IDS.withTimestamp,
                  image: nativeMenuIcons.shareImage,
                  title: 'Share as Image with Timestamp',
                },
                {
                  id: SHARE_IMAGE_ACTION_IDS.track,
                  image: nativeMenuIcons.shareImage,
                  title: 'Share as Image',
                },
              ],
            },
            {
              id: 'playlists',
              title: 'Playlists',
              displayInline: true,
              subactions: [
                {
                  id: PLAYLIST_ACTION_IDS.addTrack,
                  image: nativeMenuIcons.addToPlaylist,
                  title: 'Add Track to Playlist…',
                },
                {
                  id: PLAYLIST_ACTION_IDS.addClip,
                  image: nativeMenuIcons.trim,
                  title: 'Add Clip from Here…',
                },
                {
                  id: PLAYLIST_ACTION_IDS.addQueue,
                  image: nativeMenuIcons.addToPlaylist,
                  title: 'Add Queue to Playlist…',
                },
              ],
            },
          ]
        : []),
      ...(navigationActions.length
        ? [
            {
              id: 'performance',
              title: 'Go To',
              displayInline: true,
              subactions: navigationActions,
            },
          ]
        : []),
      ...(SUPPORTS_AUDIO_ADJUSTMENTS
        ? [
            {
              id: 'listening',
              title: 'Listening',
              displayInline: true,
              subactions: [
                {
                  id: AUDIO_ADJUSTMENTS_ACTION_ID,
                  image: nativeMenuIcons.audioAdjustments,
                  title: 'Audio Equalizer',
                },
              ],
            },
          ]
        : []),
    ],
    [hasCurrentTrack, navigationActions]
  );

  const handleAction = useCallback(
    (actionId: PlayerActionId) => {
      if (
        actionId === SHARE_IMAGE_ACTION_IDS.withTimestamp ||
        actionId === SHARE_IMAGE_ACTION_IDS.track
      ) {
        shareNowPlayingImage({ timestamp: actionId === SHARE_IMAGE_ACTION_IDS.withTimestamp });
        return;
      }
      if (actionId === AUDIO_ADJUSTMENTS_ACTION_ID) {
        router.push('/relisten/audio-adjustments');
        return;
      }
      // Both open the sheet over the player, like the equalizer.
      if (actionId === PLAYLIST_ACTION_IDS.addTrack || actionId === PLAYLIST_ACTION_IDS.addClip) {
        const current = player.queue.currentTrack;
        if (current) {
          const startMs =
            actionId === PLAYLIST_ACTION_IDS.addClip
              ? Math.round(current.fileTime(player.progress?.elapsed ?? 0) * 1000)
              : undefined;
          if (
            startMs != null &&
            (startMs <= 0 ||
              (current.sourceTrack.duration != null &&
                current.sourceTrack.duration * 1000 - startMs < MIN_RANGE_MS))
          ) {
            showToast('Choose a start after 0:00 with at least 5 seconds left.');
            return;
          }
          openAddToPlaylist(
            router,
            [{ trackId: trackIdForSourceTrack(current.sourceTrack), startMs }],
            { linkable: false }
          );
        }
        return;
      }
      if (actionId === PLAYLIST_ACTION_IDS.addQueue) {
        const tracks = player.queue.orderedTracks.map((track) => ({
          trackId: trackIdForSourceTrack(track.sourceTrack),
          startMs: track.playlistContext?.startMs,
          endMs: track.playlistContext?.endMs,
        }));
        openAddToPlaylist(router, tracks, { linkable: false });
        return;
      }

      handleNavigationAction(actionId);
    },
    [handleNavigationAction, player]
  );

  return { actions, handleAction };
}

export function PlayerActionsMenu({ children }: { children: ReactNode }) {
  const { actions, handleAction } = usePlayerActions();

  if (actions.length === 0) {
    return children;
  }

  return (
    <NativeMenuView
      actions={actions}
      onPressAction={({ nativeEvent }) => handleAction(nativeEvent.event as PlayerActionId)}
    >
      {children}
    </NativeMenuView>
  );
}
