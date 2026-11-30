import { useTopPlayedArtistUuidsOnce } from '@/relisten/realm/models/history/playback_history_entry_repo';
import { useFavoriteCatalogUuids } from '@/relisten/realm/root_services';
import { useMemo } from 'react';

/**
 * The artists Explore puts first: favorites plus the artists played most. The
 * played set is the same one the Artists tab uses to suggest favorites,
 * computed once per launch.
 */
export function useListenerArtistUuids(): ReadonlySet<string> {
  const favoriteArtistUuids = useFavoriteCatalogUuids('artist');
  const playedArtistUuids = useTopPlayedArtistUuidsOnce();

  return useMemo(
    () => new Set([...favoriteArtistUuids, ...playedArtistUuids]),
    [favoriteArtistUuids, playedArtistUuids]
  );
}
