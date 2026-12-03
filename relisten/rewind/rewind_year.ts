/**
 * Which year Rewind covers on a given day, and when Explore shows it.
 *
 * In December, Rewind is the current year so far. From January 1 it is the
 * finished year, which Library keeps until the next December.
 */
export function rewindYearFor(now: Date): number {
  return now.getMonth() === 11 ? now.getFullYear() : now.getFullYear() - 1;
}

/** Explore's tray runs December 1 through January 31. */
export function isRewindSeason(now: Date): boolean {
  return now.getMonth() === 11 || now.getMonth() === 0;
}

/** The year's plays, in the device's current time zone: [January 1, next January 1). */
export function rewindYearRange(year: number): { start: Date; end: Date } {
  return { start: new Date(year, 0, 1), end: new Date(year + 1, 0, 1) };
}
