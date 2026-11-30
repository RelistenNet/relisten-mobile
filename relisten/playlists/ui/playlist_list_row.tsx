import {
  playlistFollowerFact,
  playlistTrackPlays30d,
  type PlaylistAudience,
} from '../playlist_audience';
import { PlaylistRowLayout, type PlaylistFact } from './playlist_row_layout';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { View } from 'react-native';
import colors from 'tailwindcss/colors';
import { Link } from 'expo-router';
import { Playlist } from '@/relisten/realm/models/playlists/playlist';
import { RelistenBlue } from '@/relisten/relisten_blue';
import {
  artistLine,
  playlistDisplayName,
  playlistOwnerFact,
  playlistSizeFacts,
} from '@/relisten/playlists/playlist_format';
import type { PlaylistSummary } from '@/relisten/playlists/playlist_hooks';
import { useGroupSegment } from '@/relisten/util/routes';

/**
 * A playlist in a list: its name, the artists in it, then its size, author
 * and audience, each with an icon. A followed playlist also names its owner,
 * or says it's unavailable. A favorite gets the heart show rows use.
 * The list supplies the summary from usePlaylistSummaries, which reads every
 * row's tracks in one query. `compact` keeps only the name and size.
 */
export function PlaylistListRow({
  playlist,
  summary,
  favorite,
  compact = false,
  audience,
}: {
  playlist: Playlist;
  summary: PlaylistSummary;
  favorite: boolean;
  compact?: boolean;
  audience?: PlaylistAudience;
}) {
  const groupSegment = useGroupSegment();
  const followed = playlist.access === 'follower';
  // Named once its details arrive: a new follow's head, or a new copy's snapshot.
  const name = playlistDisplayName(playlist);
  const facts: PlaylistFact[] = playlist.unavailable
    ? [{ icon: 'alert-circle-outline', label: 'No longer available' }]
    : playlistSizeFacts(playlist.entryCount, summary.durationSeconds);

  if (!compact) {
    if (followed && playlist.ownerUsername) {
      facts.push(playlistOwnerFact(playlist.ownerUsername));
    }
    const followers = playlistFollowerFact(audience);
    if (followers) {
      facts.push(followers);
    }
  }

  return (
    <Link
      href={{
        pathname: `/relisten/tabs/${groupSegment}/playlists/[playlistId]` as const,
        params: { playlistId: playlist.playlistId },
      }}
      asChild
    >
      <PlaylistRowLayout
        name={name}
        artists={compact ? undefined : artistLine(summary.artistNames)}
        facts={facts}
        trackPlays30d={compact ? undefined : playlistTrackPlays30d(audience)}
        accessoryLabels={[
          favorite ? 'Favorite' : '',
          summary.allDownloaded ? 'Downloaded' : '',
        ].filter(Boolean)}
        accessory={
          favorite || summary.allDownloaded ? (
            <View className="flex-row items-center" style={{ gap: 6 }}>
              {favorite && (
                <MaterialCommunityIcons name="cards-heart" size={14} color={colors.blue['200']} />
              )}
              {summary.allDownloaded && (
                <Ionicons name="checkmark-circle-outline" size={18} color={RelistenBlue[400]} />
              )}
            </View>
          ) : undefined
        }
      />
    </Link>
  );
}
