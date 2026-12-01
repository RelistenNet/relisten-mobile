import { Stack } from 'expo-router';
import { nativeMenuIcons } from '@/relisten/components/menus/native_menu_icons';
import type { usePlaylistReaderActions } from '@/relisten/playlists/ui/playlist_reader_actions';
import { sharePlaylistLink } from '@/relisten/playlists/ui/playlist_share_actions';
import type { useRemovePlaylistDownloads } from '@/relisten/playlists/ui/playlist_download_actions';

/**
 * The search button and ••• menu for someone else's public playlist, followed or not: share its
 * link, copy it, show only downloaded tracks, remove its downloads, or report it. Share and Make a
 * Copy are also header buttons; the menu keeps them so they're where people
 * already look.
 */
export function ReaderPlaylistMenu({
  name,
  publicCode,
  reader,
  downloadedOnly,
  onToggleDownloadedOnly,
  downloads,
  onSearch,
}: {
  name: string;
  publicCode: string;
  reader: ReturnType<typeof usePlaylistReaderActions>;
  downloadedOnly: boolean;
  onToggleDownloadedOnly: () => void;
  downloads: ReturnType<typeof useRemovePlaylistDownloads>;
  onSearch: () => void;
}) {
  return (
    <Stack.Toolbar placement="right">
      <Stack.Toolbar.Button
        accessibilityLabel="Search this playlist"
        icon={nativeMenuIcons.search}
        onPress={onSearch}
      />
      <Stack.Toolbar.Menu accessibilityLabel="Playlist actions" icon={nativeMenuIcons.more}>
        <Stack.Toolbar.Menu inline>
          <Stack.Toolbar.MenuAction
            icon={nativeMenuIcons.share}
            onPress={() => sharePlaylistLink(name, publicCode)}
          >
            Share…
          </Stack.Toolbar.MenuAction>
          <Stack.Toolbar.MenuAction
            icon={nativeMenuIcons.copy}
            onPress={() => reader.copy(publicCode, name)}
          >
            Make a Copy
          </Stack.Toolbar.MenuAction>
          <Stack.Toolbar.MenuAction
            icon={nativeMenuIcons.download}
            isOn={downloadedOnly}
            onPress={onToggleDownloadedOnly}
          >
            Show Downloaded Only
          </Stack.Toolbar.MenuAction>
          <Stack.Toolbar.MenuAction
            destructive
            disabled={!downloads.canRemove}
            icon={nativeMenuIcons.delete}
            onPress={downloads.confirmRemove}
          >
            {downloads.removing ? 'Removing Downloads…' : 'Remove All Downloads…'}
          </Stack.Toolbar.MenuAction>
        </Stack.Toolbar.Menu>
        <Stack.Toolbar.Menu inline>
          <Stack.Toolbar.MenuAction
            icon={nativeMenuIcons.report}
            onPress={() => reader.report(publicCode, name)}
          >
            Report…
          </Stack.Toolbar.MenuAction>
        </Stack.Toolbar.Menu>
      </Stack.Toolbar.Menu>
    </Stack.Toolbar>
  );
}
