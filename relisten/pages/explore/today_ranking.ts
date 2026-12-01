import { popularSortValue, type PlaysWindows } from '@/relisten/realm/models/popularity';

/** The fields the ranking reads, so tests can pass plain objects. */
export interface RankableShow {
  displayDate: string;
  popularity?: PlaysWindows | null;
}

/**
 * Today's shows across every artist, by the plays their cards show (the past
 * year's), the same order as the Popular sort on Today in History's full list.
 * Ties, including shows without popularity, go newest first. Each show's plays
 * are read once, not on every comparison, because they live in Realm.
 */
export function rankTodayShows<T extends RankableShow>(shows: Iterable<T>, limit?: number): T[] {
  const ranked = [...shows]
    .map((show) => ({ show, plays: popularSortValue(show.popularity) }))
    .sort((a, b) => b.plays - a.plays || b.show.displayDate.localeCompare(a.show.displayDate))
    .map(({ show }) => show);

  return limit === undefined ? ranked : ranked.slice(0, limit);
}
