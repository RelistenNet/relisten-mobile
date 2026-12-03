import { describe, expect, it } from 'vitest';
import { computeRewind } from '@/relisten/rewind/compute_rewind';
import type { RewindCardKind } from '@/relisten/rewind/rewind_deck';
import type { RewindPlay } from '@/relisten/rewind/rewind_play';
import { shareDetails } from '@/relisten/rewind/share/share_details';

const KINDS: RewindCardKind[] = [
  'cover',
  'tapes',
  'time_machine',
  'home_venue',
  'setlist',
  'version_hunter',
  'jam',
  'soundboards',
  'clock',
  'anniversaries',
  'persona',
  'summary',
];

const plays: RewindPlay[] = Array.from({ length: 6 }, (_, day) => ({
  playedAt: new Date(`2026-05-${String(day + 5).padStart(2, '0')}T20:00:00`),
  isSonos: false,
  artist: { uuid: 'gd', name: 'Grateful Dead' },
  show: { uuid: `show-${day}`, displayDate: '1977-05-08' },
  source: { uuid: `source-${day}`, isSoundboard: day % 2 === 0 },
  track: { uuid: `track-${day}`, title: 'Dark Star', durationSeconds: 1800 },
  venue: { key: 'barton', name: 'Barton Hall', location: 'Ithaca, NY' },
  normalized: true,
  parts: [{ ordinal: 0, songId: 'dark-star', songName: 'Dark Star' }],
}));

describe('share details', () => {
  it('writes a complete message and a readable file name for every card', () => {
    const stats = computeRewind(2026, plays);

    for (const kind of KINDS) {
      const { fileName, message } = shareDetails(kind, stats, 'The Board Purist');

      expect(fileName).toMatch(/^Relisten-Rewind-2026-[A-Za-z-]+$/);
      expect(message).not.toMatch(/undefined|NaN/);
      expect(message).toMatch(/https:\/\/relisten\.net$/);
    }
  });
});
