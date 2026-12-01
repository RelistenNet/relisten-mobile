import type { Playlist } from '@/relisten/realm/models/playlists/playlist';
import type { PopularityResource } from '@/relisten/api/catalog/resources';
import type { PlaylistFact } from '@/relisten/playlists/ui/playlist_row_layout';

export interface PlaylistAudience {
  follower_count?: number | null;
  popularity?: PopularityResource | null;
  popularity_as_of?: string | null;
}

export function hasPublicPlaylistAudience(
  playlist: Pick<Playlist, 'access' | 'published' | 'takenDown' | 'unavailable' | 'archived'>
): boolean {
  return (
    !playlist.unavailable &&
    (playlist.access === 'follower' ||
      (playlist.published && !playlist.takenDown && !playlist.archived))
  );
}

/** Followers and 30-day plays, each as a short phrase; missing counts are left out. */
export function playlistAudienceParts(audience?: PlaylistAudience | null): string[] {
  const followers = audience?.follower_count;
  const plays = audience?.popularity?.windows['30d'].plays;
  const parts: string[] = [];

  if (followers != null) {
    parts.push(`${followers.toLocaleString()} ${followers === 1 ? 'follower' : 'followers'}`);
  }
  if (plays != null) {
    parts.push(
      `${plays.toLocaleString()} ${plays === 1 ? 'track play' : 'track plays'} in 30 days`
    );
  }

  return parts;
}

/** Followers as a playlist-row fact; undefined when nobody follows. */
export function playlistFollowerFact(audience?: PlaylistAudience | null): PlaylistFact | undefined {
  const followers = audience?.follower_count;
  if (!followers) {
    return undefined;
  }

  return {
    icon: 'account-heart',
    label: `${followers.toLocaleString()} ${followers === 1 ? 'follower' : 'followers'}`,
  };
}

/** Track plays in the last 30 days as a fact; undefined when there were none. */
export function playlistPlaysFact(audience?: PlaylistAudience | null): PlaylistFact | undefined {
  const plays = playlistTrackPlays30d(audience);
  if (!plays) {
    return undefined;
  }

  return {
    icon: 'play',
    label: `${plays.toLocaleString()} ${plays === 1 ? 'play' : 'plays'}`,
    spoken: `${plays.toLocaleString()} track ${plays === 1 ? 'play' : 'plays'} in the last 30 days`,
  };
}

/** Track plays in the last 30 days, or undefined when there were none. */
export function playlistTrackPlays30d(audience?: PlaylistAudience | null): number | undefined {
  return audience?.popularity?.windows['30d'].plays || undefined;
}

export function playlistAudienceLabel(audience?: PlaylistAudience | null) {
  return playlistAudienceParts(audience).join(' · ');
}
