import { describe, expect, it, vi } from 'vitest';

vi.mock('expo-crypto', () => ({ getRandomValues: (bytes: Uint8Array) => bytes }));

import type { LiveSummaryResource } from '@/relisten/api/catalog/resources';
import { formatUuidTypedId } from '@/relisten/util/typed_uuid_id';
import {
  capPerArtist,
  formatListeners,
  formatShowCount,
  formatTimesUsual,
  summarizeLiveListeners,
} from './live_listeners';

const GD = '6d3b0c2c-1f7a-4d6b-9a77-0b5b9d3f1a01';
const PHISH = '0f0c5e1e-2a3b-4c5d-8e9f-a0b1c2d3e4f5';
const UNKNOWN = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';

let next = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++next).padStart(12, '0')}`;

function show(artistUuid: string, listenedSeconds: number, extra: Record<string, unknown> = {}) {
  const sourceId = formatUuidTypedId('source', uuid());
  return {
    show: {
      id: formatUuidTypedId('show', uuid()),
      artist_id: formatUuidTypedId('artist', artistUuid),
      display_date: '1979-11-29',
      imported_venue: { name: 'Cleveland Public Hall', location: 'Cleveland, OH' },
    },
    source: { id: sourceId },
    listened_seconds: listenedSeconds,
    surprise: 1,
    is_anniversary: false,
    latest_play: {
      track: { id: formatUuidTypedId('track', uuid()), source_id: sourceId, title: 'Black Peter' },
    },
    ...extra,
  };
}

const artist = (artistUuid: string, listenedSeconds: number, showCount = 1) => ({
  artist_id: formatUuidTypedId('artist', artistUuid),
  listened_seconds: listenedSeconds,
  show_count: showCount,
});

function summary(windowMinutes = 15, extra: Partial<Record<string, unknown>> = {}) {
  return {
    window_minutes: windowMinutes,
    listened_seconds: 291_600,
    artists: [artist(PHISH, 9_000, 3), artist(UNKNOWN, 50_000, 40), artist(GD, 18_000, 12)],
    shows: [show(PHISH, 9_000), show(UNKNOWN, 50_000), show(GD, 6_300), show(GD, 11_700)],
    deep_cuts: [],
    ...extra,
  } as unknown as LiveSummaryResource;
}

const known = new Map([
  [GD, 'Grateful Dead'],
  [PHISH, 'Phish'],
]);

describe('live listeners', () => {
  it('estimates listeners from the window and groups shows under their artist', () => {
    const live = summarizeLiveListeners(summary(), known);

    expect(live.listeners).toBe(324);
    // Every artist's shows count, including artists the app doesn't know.
    expect(live.showCount).toBe(55);
    expect(live.artists.map((a) => [a.artist, a.listeners])).toEqual([
      ['Grateful Dead', 20],
      ['Phish', 10],
    ]);
    expect(live.artists[0].shows.map((s) => s.listeners)).toEqual([13, 7]);
    expect(live.shows.map((s) => [s.artist, s.listeners])).toEqual([
      ['Grateful Dead', 13],
      ['Phish', 10],
      ['Grateful Dead', 7],
    ]);
  });

  it('keeps an artist whose shows missed the 50-show list, with no shows', () => {
    const live = summarizeLiveListeners(summary(15, { shows: [show(GD, 600)] }), known);

    expect(live.artists.map((a) => [a.artist, a.shows.length])).toEqual([
      ['Grateful Dead', 1],
      ['Phish', 0],
    ]);
  });

  it('uses the window the server reports, not a fixed 15 minutes', () => {
    expect(summarizeLiveListeners(summary(30), known).listeners).toBe(162);
  });

  it('opens the recording the latest track is on, even when it is not the busiest one', () => {
    const otherSourceUuid = uuid();
    const entry = show(GD, 600);
    entry.latest_play.track.source_id = formatUuidTypedId('source', otherSourceUuid);
    const live = summarizeLiveListeners(summary(15, { shows: [entry] }), known);

    expect(live.shows[0].nowPlaying?.title).toBe('Black Peter');
    expect(live.shows[0].sourceUuid).toBe(otherSourceUuid);
  });

  it('orders deep cuts by how far above their usual rate they are', () => {
    const live = summarizeLiveListeners(
      summary(15, {
        deep_cuts: [
          show(GD, 900, { surprise: 2 }),
          show(UNKNOWN, 900, { surprise: 9 }),
          show(PHISH, 600, { surprise: 6.6 }),
        ],
      }),
      known
    );

    expect(live.deepCuts.map((s) => s.artist)).toEqual(['Phish', 'Grateful Dead']);
  });

  it('caps a mixed tray per artist without reordering it', () => {
    const live = summarizeLiveListeners(
      summary(15, { shows: [show(GD, 900), show(GD, 800), show(PHISH, 700), show(GD, 600)] }),
      known
    );

    // The third Grateful Dead show is dropped; Phish keeps its place between.
    expect(capPerArtist(live.shows, 2).map((s) => s.artist)).toEqual([
      'Grateful Dead',
      'Grateful Dead',
      'Phish',
    ]);
  });

  it('shows an anniversary deep cut at its real rate, not the damped ranking score', () => {
    const live = summarizeLiveListeners(
      summary(15, { deep_cuts: [show(GD, 900, { surprise: 2, is_anniversary: true })] }),
      known
    );

    expect(live.deepCuts[0].timesUsual).toBe(8);
  });

  it('formats counts and rates for display', () => {
    expect(formatListeners(323.6)).toBe('~324');
    expect(formatListeners(0.2)).toBe('~1');
    expect(formatShowCount(416)).toBe('~416 shows');
    expect(formatShowCount(1)).toBe('~1 show');
    expect(formatTimesUsual(6.62)).toBe('6.6× usual');
    expect(formatTimesUsual(14.4)).toBe('14× usual');
    expect(formatTimesUsual(9.96)).toBe('10× usual');
  });
});
