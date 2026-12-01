import { ListRow } from '@/relisten/components/list_row';
import { Ionicons } from '@expo/vector-icons';
import { Link, useRouter } from 'expo-router';
import { TouchableOpacity, View } from 'react-native';
import { ItemSeparator } from '@/relisten/components/item_separator';
import { SectionHeader } from '@/relisten/components/section_header';
import { RelistenText } from '@/relisten/components/relisten_text';
import {
  useIsFavoritePlaylist,
  usePlaylistSummaries,
  usePlaylists,
} from '@/relisten/playlists/playlist_hooks';
import { PlaylistListRow } from '@/relisten/playlists/ui/playlist_list_row';
import { openNewPlaylist } from '@/relisten/playlists/ui/playlist_navigation';

const PREVIEW_COUNT = 3;

/**
 * Playlists on My Library: favorites first, then the most recently edited, up
 * to three; a + in the header to make one, and See All only when there are
 * more than fit. With none yet, the section offers to make the first.
 *
 * In Downloaded mode it lists every playlist with a downloaded track instead,
 * and hides when there are none.
 */
export function MyPlaylistsSection({ downloadedOnly = false }: { downloadedOnly?: boolean }) {
  const router = useRouter();
  const playlists = usePlaylists();
  const isFavorite = useIsFavoritePlaylist();
  const ordered = [
    ...playlists.filter((playlist) => isFavorite(playlist)),
    ...playlists.filter((playlist) => !isFavorite(playlist)),
  ];
  // Downloaded mode needs every playlist's download count to choose; otherwise
  // only the previewed rows are summarized.
  const summaryOf = usePlaylistSummaries(
    downloadedOnly ? ordered : ordered.slice(0, PREVIEW_COUNT)
  );
  const preview = downloadedOnly
    ? ordered.filter((playlist) => summaryOf(playlist.playlistId).downloaded > 0)
    : ordered.slice(0, PREVIEW_COUNT);

  if (downloadedOnly && preview.length === 0) {
    return null;
  }

  return (
    <View>
      {/* The + keeps the header's standard height; hitSlop gives it a full-size
          tap target without growing the row. */}
      <SectionHeader className="flex-row items-center">
        <RelistenText accessibilityRole="header" className="flex-1 text-m font-bold">
          Playlists
        </RelistenText>
        {!downloadedOnly && (
          <TouchableOpacity
            accessibilityLabel="New Playlist"
            accessibilityRole="button"
            hitSlop={12}
            // The icon is taller than the title's line; a negative margin keeps
            // it from adding height to the header.
            style={{ marginVertical: -4 }}
            onPress={() => openNewPlaylist(router)}
          >
            <Ionicons name="add" size={20} color="white" />
          </TouchableOpacity>
        )}
      </SectionHeader>

      {preview.length === 0 && (
        <ListRow
          title="New Playlist…"
          subtitle="Or add songs from any show’s ••• menu"
          onPress={() => openNewPlaylist(router)}
        />
      )}
      {preview.map((playlist, index) => (
        <View key={playlist.playlistId}>
          {index > 0 && <ItemSeparator />}
          <PlaylistListRow
            playlist={playlist}
            summary={summaryOf(playlist.playlistId)}
            favorite={isFavorite(playlist)}
          />
        </View>
      ))}
      {!downloadedOnly && playlists.length > PREVIEW_COUNT && (
        <>
          <ItemSeparator />
          <Link href={{ pathname: '/relisten/tabs/(myLibrary)/playlists' }} asChild>
            <ListRow title={`See All ${playlists.length} Playlists`} />
          </Link>
        </>
      )}
    </View>
  );
}
