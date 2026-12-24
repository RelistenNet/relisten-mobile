import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { computeRewind, longestStreak } from '@/relisten/rewind/compute_rewind';
import { buildRewindDeck } from '@/relisten/rewind/rewind_deck';
import type { RewindPart, RewindPlay } from '@/relisten/rewind/rewind_play';

// Day boundaries are the device's; these cases are written in Pacific time.
const originalTz = process.env.TZ;
beforeAll(() => {
  process.env.TZ = 'America/Los_Angeles';
});
afterAll(() => {
  process.env.TZ = originalTz;
});

let counter = 0;
function play(
  playedAt: string,
  overrides: Partial<Omit<RewindPlay, 'playedAt'>> & { parts?: RewindPart[] } = {}
): RewindPlay {
  counter += 1;
  return {
    playedAt: new Date(playedAt),
    isSonos: false,
    artist: { uuid: 'gd', name: 'Grateful Dead' },
    show: { uuid: `show-${counter}`, displayDate: '1977-05-08' },
    source: { uuid: `source-${counter}`, isSoundboard: true },
    track: { uuid: `track-${counter}`, title: 'Track', durationSeconds: 300 },
    normalized: (overrides.parts?.length ?? 0) > 0,
    parts: [],
    ...overrides,
  };
}

const part = (ordinal: number, songId?: string): RewindPart => ({
  ordinal,
  songId,
  songName: songId ? songId.toUpperCase() : undefined,
});

it('ranks one venue across eras while showing the name from each concert', () => {
  const venue = { key: 'albany', canonicalName: 'MVP Arena' };
  const stats = computeRewind(2026, [
    play('2026-03-01T20:00:00', { venue: { ...venue, name: 'Knickerbocker Arena' } }),
    play('2026-03-02T20:00:00', { venue: { ...venue, name: 'Pepsi Arena' } }),
  ]);
  expect(stats.topShows.map((show) => show.venueName).sort()).toEqual([
    'Knickerbocker Arena',
    'Pepsi Arena',
  ]);
  expect(stats.venues.top).toMatchObject([{ name: 'MVP Arena', shows: 2 }]);
});

describe('setlist', () => {
  it('credits every song in a multi-part track', () => {
    const stats = computeRewind(2026, [
      play('2026-03-01T20:00:00', { parts: [part(0, 'scarlet'), part(1, 'fire')] }),
    ]);

    expect(stats.setlist.songs.map((song) => song.id).sort()).toEqual(['fire', 'scarlet']);
  });

  it('falls back to track titles when a track has no normalization', () => {
    const stats = computeRewind(2026, [
      play('2026-03-01T20:00:00', { parts: [part(0, 'bertha')] }),
      play('2026-03-02T20:00:00', { track: { uuid: 'a', title: 'Bertha ->' } }),
      play('2026-03-03T20:00:00', { track: { uuid: 'b', title: 'Jack Straw' } }),
    ]);

    expect(stats.setlist.songs.map((song) => [song.name, song.plays])).toEqual([
      ['BERTHA', 2],
      ['Jack Straw', 1],
    ]);
  });

  it('reports coverage as the share of plays the catalog normalized', () => {
    const stats = computeRewind(2026, [
      play('2026-03-01T20:00:00', { parts: [part(0, 'a')] }),
      play('2026-03-01T21:00:00'),
    ]);

    expect(stats.setlist.coverage).toBe(0.5);
  });
});

describe('anniversaries', () => {
  it('counts an 11 PM Pacific play on May 8 for a May 8 show', () => {
    const stats = computeRewind(2026, [play('2026-05-08T23:00:00-07:00')]);

    expect(stats.anniversaries).toHaveLength(1);
  });

  it('never matches a show with an unknown day', () => {
    const stats = computeRewind(2026, [
      play('2026-05-08T12:00:00', { show: { uuid: 'partial', displayDate: '1977-05-XX' } }),
    ]);

    expect(stats.anniversaries).toHaveLength(0);
  });
});

describe('streaks', () => {
  const streak = (...times: string[]) => longestStreak(times.map((time) => play(time)));

  it('continues across consecutive days even 40 hours apart', () => {
    expect(streak('2026-03-02T07:00:00', '2026-03-03T23:00:00')).toBe(2);
  });

  it('forgives one missing day under 36 hours and counts it', () => {
    expect(streak('2026-03-02T23:00:00', '2026-03-04T09:00:00')).toBe(3);
  });

  it('breaks when a missing day leaves 36 hours or more between plays', () => {
    expect(streak('2026-03-02T21:00:00', '2026-03-04T20:00:00')).toBe(1);
  });

  it('continues across the spring DST change', () => {
    expect(streak('2026-03-07T22:00:00', '2026-03-08T22:00:00', '2026-03-09T22:00:00')).toBe(3);
  });
});

describe('estimated listening time', () => {
  it('caps each play at its track length and counts skips by the gap', () => {
    const stats = computeRewind(2026, [
      play('2026-03-01T20:00:00', { track: { uuid: 'a', title: 'A', durationSeconds: 1200 } }),
      play('2026-03-01T20:04:00', { track: { uuid: 'b', title: 'B', durationSeconds: 300 } }),
      play('2026-03-01T23:00:00', { track: { uuid: 'c', title: 'C', durationSeconds: 600 } }),
    ]);

    // 4 minutes (skip), 5 minutes (capped), 10 minutes (last play).
    expect(stats.totals.estimatedSeconds).toBe(240 + 300 + 600);
  });
});

describe('long tracks', () => {
  it('ranks tracks over 15 minutes by plays, then length, and skips shorter ones', () => {
    const dark = { uuid: 'dark', title: 'Dark Star', durationSeconds: 1800 };
    const other = { uuid: 'other', title: 'Other One', durationSeconds: 1500 };
    const short = { uuid: 'short', title: 'Bertha', durationSeconds: 400 };
    const stats = computeRewind(2026, [
      play('2026-03-01T20:00:00', { track: other }),
      play('2026-03-02T20:00:00', { track: other }),
      play('2026-03-03T20:00:00', { track: dark }),
      play('2026-03-04T20:00:00', { track: short }),
    ]);

    expect(stats.jam?.longest.uuid).toBe('dark');
    expect(stats.jam?.topLongTracks.map((track) => [track.uuid, track.plays])).toEqual([
      ['other', 2],
      ['dark', 1],
    ]);
  });
});

describe('persona', () => {
  // Recent audience recordings at noon, so only one artist (The Loyalist)
  // stands out unless a test says otherwise.
  const plain = (counter: number) => ({
    show: { uuid: `recent-${counter}`, displayDate: '2020-01-01' },
    source: { uuid: `aud-${counter}`, isSoundboard: false },
  });
  const days = (count: number, overrides: Parameters<typeof play>[1] = {}) =>
    Array.from({ length: count }, (_, day) =>
      play(`2026-04-${String(day + 1).padStart(2, '0')}T12:00:00`, {
        ...plain(day),
        ...overrides,
      })
    );

  it('earns a trait only at its threshold', () => {
    const sonos = days(3, { isSonos: true });
    const phone = days(7);

    expect(computeRewind(2026, [...sonos, ...phone]).persona.traits).toContain('living_room_dj');
    expect(computeRewind(2026, [...sonos.slice(1), ...phone]).persona.traits).not.toContain(
      'living_room_dj'
    );
  });

  it('leads with the trait furthest past its threshold', () => {
    // Every play is one artist (1.0 / 0.8 = 1.25) and goes to Sonos (1.0 / 0.3 ≈ 3.3).
    const stats = computeRewind(2026, days(5, { isSonos: true }));

    expect(stats.persona.traits).toEqual(['living_room_dj', 'loyalist']);
  });

  it('counts a show as revisited once per day, however many tracks were played', () => {
    const show = { uuid: 'msg', displayDate: '2020-01-01' };
    const stats = computeRewind(2026, [
      ...days(5, { show }),
      play('2026-04-05T13:00:00', { ...plain(5), show }),
      play('2026-04-05T14:00:00', { ...plain(6), show }),
    ]);

    expect(stats.persona.measures.rewinder).toBe(5);
    expect(stats.persona.traits).toContain('rewinder');
  });
});

describe('deck', () => {
  it('opens a progress card below 20 shows', () => {
    const deck = buildRewindDeck(computeRewind(2026, [play('2026-03-01T20:00:00')]));

    expect(deck).toEqual({ kind: 'locked', shows: 1, needed: 20 });
  });

  it('leaves out the song cards when no songs matched and keeps the rest', () => {
    const plays = Array.from({ length: 25 }, (_, day) =>
      play(`2026-04-${String(day + 1).padStart(2, '0')}T20:00:00`)
    );
    const deck = buildRewindDeck(computeRewind(2026, plays));

    expect(deck.kind).toBe('deck');
    if (deck.kind === 'deck') {
      expect(deck.cards).not.toContain('setlist');
      expect(deck.cards).not.toContain('version_hunter');
      expect(deck.cards).toEqual(expect.arrayContaining(['cover', 'tapes', 'clock', 'summary']));
    }
  });
});
