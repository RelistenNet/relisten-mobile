/** Cards per artist for the listener's artists; other artists get one. */
export const NEW_FOR_YOU_PER_ARTIST = 3;

/**
 * Orders recently added shows for one listener: the listener's artists first,
 * up to three newest shows each, then the newest show from each other artist.
 * One artist's first import can add hundreds of shows at once (Deadstein added
 * 167 in a single run), and the cap keeps that from filling the shelf whoever
 * the artist is. The input is the server's order, newest upload first, and
 * that order holds within each group.
 */
export function rankNewForYou<T>(
  shows: readonly T[],
  artistUuidOf: (show: T) => string | undefined,
  listenerArtistUuids: ReadonlySet<string>,
  limit: number
): T[] {
  const yours: T[] = [];
  const others: T[] = [];
  const countByArtist = new Map<string, number>();

  for (const show of shows) {
    const artistUuid = artistUuidOf(show);
    if (artistUuid === undefined) {
      continue;
    }

    const isYours = listenerArtistUuids.has(artistUuid);
    const count = countByArtist.get(artistUuid) ?? 0;
    if (count >= (isYours ? NEW_FOR_YOU_PER_ARTIST : 1)) {
      continue;
    }

    countByArtist.set(artistUuid, count + 1);
    (isYours ? yours : others).push(show);
  }

  return [...yours, ...others].slice(0, limit);
}
