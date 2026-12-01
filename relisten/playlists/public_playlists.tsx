import {
  playlistFollowerFact,
  playlistTrackPlays30d,
  type PlaylistAudience,
} from '@/relisten/playlists/playlist_audience';
import { artistLine, playlistOwnerFact } from '@/relisten/playlists/playlist_format';
import { PlaylistRowLayout, type PlaylistFact } from '@/relisten/playlists/ui/playlist_row_layout';
import { Artist } from '@/relisten/realm/models/artist';
import { useQuery } from '@/relisten/realm/schema';
import { parseUuidTypedId } from '@/relisten/util/typed_uuid_id';
import { useMemo } from 'react';
import { useGroupSegment } from '@/relisten/util/routes';
import { Link } from 'expo-router';

/** One row of `GET /v1/public-playlists`, the fields the app reads. */
export interface PublicPlaylistCard extends PlaylistAudience {
  playlist_id: string;
  public_code: string;
  name: string;
  owner: { username: string };
  track_count: number;
  duration_seconds: number;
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

/**
 * A public playlist: its artists, size, author and audience, opening the
 * shared view in this tab. `artistNames` maps artist UUIDs to names; the list
 * supplies it once rather than each row querying Realm.
 */
export function PublicPlaylistRow({
  playlist,
  artistNames,
}: {
  playlist: PublicPlaylistCard;
  artistNames: ReadonlyMap<string, string>;
}) {
  const group = useGroupSegment();
  const names = (playlist.artist_ids ?? [])
    .map((id) => artistNames.get(parseUuidTypedId(id, 'artist') ?? ''))
    .filter((name): name is string => !!name);
  const followers = playlistFollowerFact(playlist);
  const facts: PlaylistFact[] = [
    playlistOwnerFact(playlist.owner.username),
    ...(followers ? [followers] : []),
  ];

  return (
    <Link
      href={{
        pathname: `/relisten/tabs/${group}/playlists/shared/[publicCode]`,
        params: { publicCode: playlist.public_code },
      }}
      asChild
    >
      <PlaylistRowLayout
        name={playlist.name}
        artists={artistLine(names)}
        facts={facts}
        trackPlays30d={playlistTrackPlays30d(playlist)}
        durationSeconds={playlist.duration_seconds}
      />
    </Link>
  );
}

/**
 * Names of the artists these playlists list, by UUID. Only those artists are
 * looked up, rather than mapping the whole artist table on every change.
 */
export function useArtistNames(
  playlists: ReadonlyArray<PublicPlaylistCard>
): ReadonlyMap<string, string> {
  // A string key keeps the query stable across renders with the same artists.
  const uuidsKey = [
    ...new Set(
      playlists.flatMap((playlist) =>
        (playlist.artist_ids ?? []).map((id) => parseUuidTypedId(id, 'artist') ?? '')
      )
    ),
  ]
    .filter(Boolean)
    .sort()
    .join(',');
  const uuids = useMemo(() => uuidsKey.split(',').filter(Boolean), [uuidsKey]);
  const artists = useQuery(Artist, (rows) => rows.filtered('uuid IN $0', uuids), [uuids]);

  return useMemo(
    () => new Map([...artists].map((artist) => [artist.uuid, artist.name])),
    [artists]
  );
}
