import {
  playlistFollowerFact,
  playlistTrackPlays30d,
  type PlaylistAudience,
} from '../playlist_audience';
import { PlaylistRowLayout, type PlaylistFact } from './playlist_row_layout';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { View } from 'react-native';
import colors from 'tailwindcss/colors';
import { Link } from 'expo-router';
import { Playlist } from '@/relisten/realm/models/playlists/playlist';
import { SourceTrackSucceededIndicator } from '@/relisten/components/source/source_track_offline_indicator';
import {
  artistLine,
  playlistDisplayName,
  playlistOwnerFact,
} from '@/relisten/playlists/playlist_format';
import type { PlaylistSummary } from '@/relisten/playlists/playlist_hooks';
import { useGroupSegment } from '@/relisten/util/routes';
import { DOWNLOADED_ONLY_PARAM } from '@/relisten/util/netinfo';
import { DownloadedOnlyLinksContext } from '@/relisten/util/push_show';
import { useContext } from 'react';

/**
 * One of your playlists in a list, in PlaylistRowLayout. A followed playlist
 * names its owner; an unavailable one says so. A favorite gets the heart show
 * rows use. The list supplies the summary from usePlaylistSummaries, which
 * reads every row's tracks in one query. `compact` keeps only the name and
 * length.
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
  const downloadedOnly = useContext(DownloadedOnlyLinksContext);
  const followed = playlist.access === 'follower';
  // Like a show, a playlist is marked once any of its tracks is on the phone;
  // its own screen says how many.
  const hasDownloads = summary.downloaded > 0;
  // Named once its details arrive: a new follow's head, or a new copy's snapshot.
  const name = playlistDisplayName(playlist);
  const facts: PlaylistFact[] = playlist.unavailable
    ? [{ icon: 'alert-circle-outline', label: 'No longer available' }]
    : [];

  if (!compact && !playlist.unavailable) {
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
        params: {
          playlistId: playlist.playlistId,
          ...(downloadedOnly ? { [DOWNLOADED_ONLY_PARAM]: '1' } : {}),
        },
      }}
      asChild
    >
      <PlaylistRowLayout
        name={name}
        artists={compact ? undefined : artistLine(summary.artistNames)}
        facts={facts}
        trackPlays30d={compact ? undefined : playlistTrackPlays30d(audience)}
        durationSeconds={playlist.unavailable ? undefined : summary.durationSeconds}
        accessoryLabels={[favorite ? 'Favorite' : '', hasDownloads ? 'Downloaded' : ''].filter(
          Boolean
        )}
        accessory={
          favorite || hasDownloads ? (
            <View className="flex-row items-center" style={{ gap: 6 }}>
              {favorite && (
                <MaterialCommunityIcons name="cards-heart" size={14} color={colors.blue['200']} />
              )}
              {hasDownloads && <SourceTrackSucceededIndicator size={14} />}
            </View>
          ) : undefined
        }
      />
    </Link>
  );
}
