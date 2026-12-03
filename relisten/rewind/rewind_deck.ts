import type { RewindStats } from '@/relisten/rewind/compute_rewind';

/** Below this many distinct shows, Rewind opens one progress card instead of the deck. */
export const UNLOCK_SHOWS = 20;

export type RewindCardKind =
  | 'cover'
  | 'tapes'
  | 'time_machine'
  | 'home_venue'
  | 'setlist'
  | 'version_hunter'
  | 'jam'
  | 'soundboards'
  | 'clock'
  | 'anniversaries'
  | 'persona'
  | 'summary';

export type RewindDeck =
  | { kind: 'locked'; shows: number; needed: number }
  | { kind: 'deck'; cards: RewindCardKind[] };

/** The cards to show, in order, leaving out any card whose rule isn't met. */
export function buildRewindDeck(stats: RewindStats): RewindDeck {
  if (stats.totals.shows < UNLOCK_SHOWS) {
    return { kind: 'locked', shows: stats.totals.shows, needed: UNLOCK_SHOWS };
  }

  const cards: RewindCardKind[] = ['cover', 'tapes'];
  if (stats.timeMachine.byYear.filter((entry) => entry.plays > 0).length >= 3) {
    cards.push('time_machine');
  }
  if (stats.venues.knownCount >= 5) {
    cards.push('home_venue');
  }
  if (stats.setlist.matchedSongCount >= 8) {
    cards.push('setlist');
  }
  if (stats.versionHunter) {
    cards.push('version_hunter');
  }
  if (stats.jam) {
    cards.push('jam');
  }
  if (stats.soundboards.soundboardPlays > 0 && stats.soundboards.otherPlays > 0) {
    cards.push('soundboards');
  }
  cards.push('clock');
  if (stats.anniversaries.length > 0) {
    cards.push('anniversaries');
  }
  if (stats.persona.traits.length > 0) {
    cards.push('persona');
  }
  cards.push('summary');

  return { kind: 'deck', cards };
}
