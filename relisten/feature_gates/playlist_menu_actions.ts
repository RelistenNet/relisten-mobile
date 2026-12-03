import type { MenuAction } from '@/relisten/components/menus/native_menu_view';

/** The action ids playlist menu items use; groups use `playlists`. */
const PLAYLIST_MENU_IDS = new Set(['playlists', 'add-to-playlist', 'select']);

/**
 * A menu without its playlist items when the gate is off: the Playlists
 * group, Add to Playlist and Select Tracks (selecting only adds to a
 * playlist). Groups left empty are dropped.
 */
export function withoutPlaylistActions(
  actions: MenuAction[],
  playlistsEnabled: boolean
): MenuAction[] {
  if (playlistsEnabled) {
    return actions;
  }
  return actions.flatMap((action) => {
    if (action.id && PLAYLIST_MENU_IDS.has(action.id)) {
      return [];
    }
    if (!action.subactions) {
      return [action];
    }
    const subactions = withoutPlaylistActions(action.subactions, false);
    return subactions.length > 0 ? [{ ...action, subactions }] : [];
  });
}
