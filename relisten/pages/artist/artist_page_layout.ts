/**
 * An artist with fewer shows than this opens on one page of shows grouped by
 * year; a year list would mostly hold years with one or two shows each.
 */
export const COMPACT_ARTIST_PAGE_MAX_SHOWS = 25;

export type ArtistPageLayout = 'compact' | 'years';

export function artistPageLayout(showCount: number): ArtistPageLayout {
  return showCount < COMPACT_ARTIST_PAGE_MAX_SHOWS ? 'compact' : 'years';
}

/** One section per year, oldest first, each in date order. */
export function groupShowsByYear<T extends { displayDate: string }>(shows: Iterable<T>) {
  const byYear = new Map<string, T[]>();
  for (const show of shows) {
    const year = show.displayDate.slice(0, 4);
    const section = byYear.get(year);
    if (section) {
      section.push(show);
    } else {
      byYear.set(year, [show]);
    }
  }

  return [...byYear.keys()].sort().map((year) => ({
    sectionTitle: year,
    data: byYear.get(year)!.sort((a, b) => a.displayDate.localeCompare(b.displayDate)),
  }));
}
