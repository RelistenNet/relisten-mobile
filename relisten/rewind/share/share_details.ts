import type { RewindStats } from '@/relisten/rewind/compute_rewind';
import type { RewindCardKind } from '@/relisten/rewind/rewind_deck';
import {
  formatAboutHours,
  formatDuration,
  formatHour,
  plural,
} from '@/relisten/rewind/rewind_format';
import type { ShareDetails } from '@/relisten/rewind/share/share_card';

const CARD_NAMES: Record<RewindCardKind, string> = {
  cover: 'Cover',
  tapes: 'Shows',
  time_machine: 'Recording-Years',
  home_venue: 'Venues',
  setlist: 'Setlist',
  version_hunter: 'Version-Hunter',
  jam: 'Longest-Track',
  soundboards: 'Recordings',
  clock: 'When-You-Listen',
  anniversaries: 'On-This-Day',
  persona: 'Persona',
  summary: 'Summary',
};

/**
 * The file name and text that go with a shared card: "Relisten Rewind
 * <year>:" and one first-person line about that card, then a link to
 * Relisten itself, since nobody else can open someone's Rewind.
 */
export function shareDetails(
  kind: RewindCardKind,
  stats: RewindStats,
  personaTitle: string | undefined
): ShareDetails {
  return {
    fileName: `Relisten-Rewind-${stats.year}-${CARD_NAMES[kind]}`,
    message: `Relisten Rewind ${stats.year}: ${shareLine(kind, stats, personaTitle)}\n\nCheck out Relisten at https://relisten.net`,
  };
}

function shareLine(
  kind: RewindCardKind,
  stats: RewindStats,
  personaTitle: string | undefined
): string {
  const { totals } = stats;
  switch (kind) {
    case 'cover':
      return `${plural(totals.shows, 'show')} from ${plural(totals.artists, 'artist')}, ${formatAboutHours(totals.estimatedSeconds)} of live music.`;
    case 'tapes':
      return `${plural(totals.shows, 'different show')} this year.`;
    case 'time_machine':
      return `My most-played recording year was ${stats.timeMachine.peakYear}.`;
    case 'home_venue':
      return `My most-played venue was ${stats.venues.top[0]?.name}.`;
    case 'setlist':
      return `My most-played songs were ${listOf(stats.setlist.songs.slice(0, 3).map((song) => song.name))}.`;
    case 'version_hunter':
      return `I heard ${stats.versionHunter?.songName} from ${plural(stats.versionHunter?.showCount ?? 0, 'different show')}.`;
    case 'jam':
      return `My longest track was ${stats.jam?.longest.title} (${formatDuration(stats.jam?.longest.seconds ?? 0)}).`;
    case 'soundboards': {
      const { soundboardPlays, otherPlays } = stats.soundboards;
      const share = Math.round((soundboardPlays / (soundboardPlays + otherPlays)) * 100);
      return `${share}% of my plays were soundboard recordings.`;
    }
    case 'clock':
      return `I listened most around ${formatHour(stats.clock.peakHour)}.`;
    case 'anniversaries':
      return `I played ${plural(stats.anniversaries.length, 'show')} on ${stats.anniversaries.length === 1 ? 'its anniversary' : 'their anniversaries'}.`;
    case 'persona':
      return personaTitle ? `I'm ${personaTitle}.` : 'My listening persona.';
    case 'summary':
      return `${plural(totals.shows, 'show')}, ${plural(totals.plays, 'track')}, ${formatAboutHours(totals.estimatedSeconds)} of live music.`;
  }
}

function listOf(items: string[]) {
  if (items.length <= 1) {
    return items.join('');
  }
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}
