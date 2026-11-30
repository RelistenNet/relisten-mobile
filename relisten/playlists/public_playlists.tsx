import { ListRow } from '@/relisten/components/list_row';
import {
  playlistAudienceLabel,
  type PlaylistAudience,
} from '@/relisten/playlists/playlist_audience';
import { useGroupSegment } from '@/relisten/util/routes';
import { Link } from 'expo-router';

/** One row of `GET /v1/public-playlists`, the fields the app reads. */
export interface PublicPlaylistCard extends PlaylistAudience {
  playlist_id: string;
  public_code: string;
  name: string;
  owner: { username: string };
  /** Typed `artist_…` IDs, the artist with the most tracks first. */
  artist_ids?: string[];
}

export interface PublicPlaylistPage {
  playlists: PublicPlaylistCard[];
  next_cursor: string | null;
}

export type PublicPlaylistSort = 'recent' | 'followers' | 'plays';

export function publicPlaylistsPath(
  sort: PublicPlaylistSort,
  { cursor, limit }: { cursor?: string; limit?: number } = {}
) {
  const params = new URLSearchParams({ sort });
  if (cursor) {
    params.set('cursor', cursor);
  }
  if (limit !== undefined) {
    params.set('limit', String(limit));
  }

  return `/v1/public-playlists?${params}`;
}

/** A public playlist: its author and audience, opening the shared view in this tab. */
export function PublicPlaylistRow({ playlist }: { playlist: PublicPlaylistCard }) {
  const group = useGroupSegment();

  return (
    <Link
      href={{
        pathname: `/relisten/tabs/${group}/playlists/shared/[publicCode]`,
        params: { publicCode: playlist.public_code },
      }}
      asChild
    >
      <ListRow
        title={playlist.name}
        subtitle={[`@${playlist.owner.username}`, playlistAudienceLabel(playlist)]
          .filter(Boolean)
          .join(' · ')}
      />
    </Link>
  );
}
