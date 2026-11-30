/**
 * Moves playlists whose top artist is one of the listener's to the front,
 * keeping the server's order (most played first) within each group, then takes
 * the first `limit`. Reordering happens before the cut so a matching playlist
 * further down the page still makes the section.
 *
 * `topArtistUuid` returns the playlist's artist with the most tracks, already
 * decoded from the typed `artist_…` ID.
 */
export function prioritizePlaylists<T>(
  playlists: readonly T[],
  listenerArtistUuids: ReadonlySet<string>,
  topArtistUuid: (playlist: T) => string | undefined,
  limit: number
): T[] {
  const isListeners = (playlist: T) => {
    const artistUuid = topArtistUuid(playlist);
    return artistUuid !== undefined && listenerArtistUuids.has(artistUuid);
  };

  return [
    ...playlists.filter(isListeners),
    ...playlists.filter((playlist) => !isListeners(playlist)),
  ].slice(0, limit);
}
