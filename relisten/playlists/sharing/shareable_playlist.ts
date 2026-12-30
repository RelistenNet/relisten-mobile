import type Realm from 'realm';
import { hasPublicPlaylistAudience } from '@/relisten/playlists/playlist_audience';
import { Playlist } from '@/relisten/realm/models/playlists/playlist';
import { isPublicCode, type PublicPlaylistSnapshot } from './sharing_wire';

/** A playlist anyone with its link can open, as a share names it. */
export interface ShareablePlaylist {
  publicCode: string;
  name: string;
  /** Absent for the listener's own playlist. */
  ownerUsername?: string;
}

// Public playlists opened from a link this session. Playing one stores
// nothing, so this is how a share of what's playing can still name it.
const opened = new Map<string, ShareablePlaylist>();

export function rememberOpenedPublicPlaylist(snapshot: PublicPlaylistSnapshot) {
  opened.set(snapshot.playlist_id, {
    publicCode: snapshot.public_code,
    name: snapshot.metadata.name,
    ownerUsername: snapshot.owner.username,
  });
}

/**
 * The playlist a queued track came from, if anyone with its link can open it
 * now. A private playlist is never named: its name isn't the listener's to share.
 */
export function shareablePlaylist(realm: Realm, playlistId: string): ShareablePlaylist | undefined {
  const stored = realm.objectForPrimaryKey(Playlist, playlistId);
  if (stored) {
    if (
      stored.deletedAt ||
      !hasPublicPlaylistAudience(stored) ||
      !isPublicCode(stored.publicCode)
    ) {
      return undefined;
    }
    return {
      publicCode: stored.publicCode,
      name: stored.name,
      ownerUsername: stored.access === 'owner' ? undefined : stored.ownerUsername,
    };
  }
  return opened.get(playlistId);
}
