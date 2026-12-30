import { playlistMomentUrl } from '@/relisten/playlists/sharing/shared_playlist_link';
import { formatTimeParam } from '@/relisten/util/track_link';

/** A public playlist, as much of it as a link needs. */
interface LinkedPlaylist {
  publicCode: string;
}

/**
 * The link to a moment. From a public playlist it opens the playlist there,
 * so the rest of the playlist follows; otherwise it opens the track there.
 * A link to a whole recording has no time: it doesn't name the track.
 */
export function nowPlayingMomentUrl({
  track,
  playlist,
  entryId,
  fileSeconds,
}: {
  track: { url: string; exact: boolean };
  playlist?: LinkedPlaylist;
  entryId?: string;
  /** The position in the track's file, not a clip's. */
  fileSeconds: number;
}): { url: string; exact: boolean } {
  const t = formatTimeParam(fileSeconds);
  if (playlist && entryId) {
    return { url: playlistMomentUrl(playlist.publicCode, { entry: entryId, t }), exact: true };
  }
  if (!track.exact || !t) {
    return track;
  }
  const url = new URL(track.url);
  url.searchParams.set('t', t);
  return { url: url.toString(), exact: true };
}
