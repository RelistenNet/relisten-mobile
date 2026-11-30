/** The fields the ranking reads, so tests can pass plain objects. */
export interface RankableShow {
  displayDate: string;
  popularity?: { windows: { days30d: { plays: number } } } | null;
}

/**
 * Today's shows across every artist, most played over the last 30 days first.
 * Shows without popularity sort last, newest first among themselves, so a
 * catalog row that predates popularity never displaces a played show.
 */
export function rankTodayShows<T extends RankableShow>(shows: Iterable<T>, limit?: number): T[] {
  const ranked = [...shows].sort((a, b) => {
    const playsA = a.popularity?.windows.days30d.plays ?? -1;
    const playsB = b.popularity?.windows.days30d.plays ?? -1;

    if (playsA !== playsB) {
      return playsB - playsA;
    }

    return b.displayDate.localeCompare(a.displayDate);
  });

  return limit === undefined ? ranked : ranked.slice(0, limit);
}
