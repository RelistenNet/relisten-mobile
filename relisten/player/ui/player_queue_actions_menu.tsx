import { nativeMenuIcons } from '@/relisten/components/menus/native_menu_icons';
import {
  usePlaylistsEnabled,
  withoutPlaylistActions,
} from '@/relisten/feature_gates/playlists_gate';
import { NativeMenuView, type MenuAction } from '@/relisten/components/menus/native_menu_view';
import { OverflowMenuTrigger } from '@/relisten/components/menus/overflow_menu_trigger';
import { useRelistenPlayer } from '@/relisten/player/relisten_player_hooks';
import { PlayerQueueTrack } from '@/relisten/player/relisten_player_queue';
import { playerTrackAccessibilityLabel } from './player_display_helpers';
import { trackIdForSourceTrack } from '@/relisten/playlists/playlist_hooks';
import { openAddToPlaylist } from '@/relisten/playlists/ui/playlist_navigation';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useCallback, useMemo } from 'react';
import { useGoToSong } from './track_navigation';

const ACTION_IDS = {
  addToPlaylist: 'add-to-playlist',
  addToQueue: 'add-to-queue',
  playNext: 'play-next',
  playNow: 'play-now',
  remove: 'remove',
} as const;

type PlayerQueueActionId = (typeof ACTION_IDS)[keyof typeof ACTION_IDS];

const BASE_ACTIONS: MenuAction[] = [
  {
    id: 'playback',
    title: 'Playback',
    displayInline: true,
    subactions: [
      { id: ACTION_IDS.playNow, image: nativeMenuIcons.play, title: 'Play Now' },
      { id: ACTION_IDS.playNext, image: nativeMenuIcons.playNext, title: 'Play Next' },
      {
        id: ACTION_IDS.addToQueue,
        image: nativeMenuIcons.addToQueue,
        title: 'Add to End of Queue',
      },
      {
        id: ACTION_IDS.addToPlaylist,
        image: nativeMenuIcons.addToPlaylist,
        title: 'Add to Playlist…',
      },
    ],
  },
  {
    id: 'queue',
    title: 'Queue',
    displayInline: true,
    subactions: [
      {
        id: ACTION_IDS.remove,
        image: nativeMenuIcons.removeFromQueue,
        title: 'Remove from Queue',
        attributes: { destructive: true },
      },
    ],
  },
];

type PlayerQueueActionsMenuProps = {
  iconAlignment?: 'center' | 'trailing';
  index: number;
  queueTrack: PlayerQueueTrack;
};

export function PlayerQueueActionsMenu({
  iconAlignment,
  index,
  queueTrack,
}: PlayerQueueActionsMenuProps) {
  const playlistsEnabled = usePlaylistsEnabled();
  const player = useRelistenPlayer();
  const { actions: songActions, handleAction: handleSongAction } = useGoToSong(
    queueTrack.sourceTrack
  );
  const actions = useMemo<MenuAction[]>(
    () =>
      songActions.length > 0
        ? [
            ...BASE_ACTIONS,
            { id: 'songs', title: '', displayInline: true, subactions: songActions },
          ]
        : BASE_ACTIONS,
    [songActions]
  );

  const handleAction = useCallback(
    (actionId: PlayerQueueActionId) => {
      switch (actionId) {
        case ACTION_IDS.playNow:
          player.playTrackAtIndex(index);
          void Haptics.selectionAsync();
          break;
        case ACTION_IDS.playNext:
          player.queue.queueNextTrack([PlayerQueueTrack.fromSourceTrack(queueTrack.sourceTrack)]);
          break;
        case ACTION_IDS.addToQueue:
          player.queue.addTrackToEndOfQueue([
            PlayerQueueTrack.fromSourceTrack(queueTrack.sourceTrack),
          ]);
          break;
        case ACTION_IDS.addToPlaylist:
          openAddToPlaylist(router, [trackIdForSourceTrack(queueTrack.sourceTrack)], {
            linkable: false,
          });
          break;
        case ACTION_IDS.remove:
          player.queue.removeTrackAtIndex(index);
          break;
      }
    },
    [index, player, queueTrack]
  );

  return (
    <NativeMenuView
      actions={withoutPlaylistActions(actions, playlistsEnabled)}
      onPressAction={({ nativeEvent }) => {
        if (!handleSongAction(nativeEvent.event)) {
          handleAction(nativeEvent.event as PlayerQueueActionId);
        }
      }}
    >
      <OverflowMenuTrigger
        accessibilityLabel={`Actions for ${playerTrackAccessibilityLabel(queueTrack.sourceTrack)}`}
        iconAlignment={iconAlignment}
      />
    </NativeMenuView>
  );
}
