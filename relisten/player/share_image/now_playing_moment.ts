import type Realm from 'realm';
import { showVenueLocation, showVenueName } from '@/relisten/components/venue_presenters';
import type { RelistenApiClient } from '@/relisten/api/client';
import type { PlayerQueueTrack } from '@/relisten/player/relisten_player_queue';
import {
  shareablePlaylist,
  type ShareablePlaylist,
} from '@/relisten/playlists/sharing/shareable_playlist';
import { trackShareLink } from '@/relisten/realm/track_links';
import { trackTitle } from '@/relisten/util/track_title';
import { nowPlayingMomentUrl } from './now_playing_moment_url';

/** What a shared image of the playing track shows, and the link its code opens. */
export interface NowPlayingMoment {
  title: string;
  artistName: string;
  /** The show's date, YYYY-MM-DD. */
  displayDate: string;
  venueName?: string;
  /** The venue's city, region and country. */
  location: string;
  /** Seconds into the track's file, where the link starts it; absent to share the track itself. */
  elapsed?: number;
  /** The file's length in seconds. */
  duration?: number;
  /** A playlist entry's range in seconds into the file, when it's trimmed. */
  clip?: { start?: number; end?: number };
  playlist?: ShareablePlaylist;
  url: string;
  /** False when the link opens only the recording, not this moment. */
  exact: boolean;
}

export async function nowPlayingMoment(
  realm: Realm,
  api: RelistenApiClient | null,
  current: PlayerQueueTrack,
  /** The player's position, which counts from a playlist clip's start; null for no moment. */
  elapsed: number | null
): Promise<NowPlayingMoment | undefined> {
  const { sourceTrack, playlistContext } = current;
  const playlist = playlistContext?.playlistId
    ? shareablePlaylist(realm, playlistContext.playlistId)
    : undefined;
  // A playlist link doesn't need the track's; skip the refresh it can wait on.
  const track =
    playlist && playlistContext?.entryId
      ? { url: '', exact: true }
      : await trackShareLink(realm, api, sourceTrack);
  if (!sourceTrack.isValid()) {
    return undefined;
  }
  const { show, artist } = sourceTrack;
  const fileSeconds = elapsed != null ? Math.floor(current.fileTime(elapsed)) : undefined;
  const { startMs, endMs } = playlistContext ?? {};
  return {
    title: trackTitle(sourceTrack).clean,
    artistName: artist.name,
    displayDate: show.displayDate,
    venueName: showVenueName(show),
    location: showVenueLocation(show),
    elapsed: fileSeconds,
    duration: sourceTrack.duration ?? undefined,
    clip:
      startMs != null || endMs != null
        ? {
            start: startMs != null ? startMs / 1000 : undefined,
            end: endMs != null ? endMs / 1000 : undefined,
          }
        : undefined,
    playlist,
    ...nowPlayingMomentUrl({
      track,
      playlist,
      entryId: playlistContext?.entryId,
      fileSeconds: fileSeconds ?? 0,
    }),
  };
}
