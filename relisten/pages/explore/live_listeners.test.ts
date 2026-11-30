import { describe, expect, it, vi } from 'vitest';

vi.mock('expo-crypto', () => ({ getRandomValues: (bytes: Uint8Array) => bytes }));

import type { LiveSummaryResource } from '@/relisten/api/catalog/resources';
import { formatUuidTypedId } from '@/relisten/util/typed_uuid_id';
import { formatListeners, summarizeLiveListeners } from './live_listeners';

const GD = '6d3b0c2c-1f7a-4d6b-9a77-0b5b9d3f1a01';
const PHISH = '0f0c5e1e-2a3b-4c5d-8e9f-a0b1c2d3e4f5';
const UNKNOWN = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const SHOW = '11111111-2222-4333-8444-555555555555';
const SOURCE = '66666666-7777-4888-8999-000000000000';

function artistEntry(uuid: string, listenedSeconds: number, withTopShow = false) {
  return {
    artist_id: formatUuidTypedId('artist', uuid),
    listened_seconds: listenedSeconds,
    show_count: 2,
    top_show: withTopShow
      ? {
          show: {
            id: formatUuidTypedId('show', SHOW),
            display_date: '1979-11-29',
            imported_venue: { name: 'Cleveland Public Hall' },
          },
          source: { id: formatUuidTypedId('source', SOURCE) },
          listened_seconds: listenedSeconds,
          is_anniversary: true,
        }
      : null,
  };
}

const summary = (windowMinutes: number) =>
  ({
    window_minutes: windowMinutes,
    listened_seconds: 291_600,
    artists: [
      artistEntry(PHISH, 9_000),
      artistEntry(UNKNOWN, 50_000),
      artistEntry(GD, 18_000, true),
    ],
  }) as unknown as LiveSummaryResource;

const known = new Map([
  [GD, 'Grateful Dead'],
  [PHISH, 'Phish'],
]);

describe('live listeners', () => {
  it('estimates listeners from the response window and orders artists by them', () => {
    const live = summarizeLiveListeners(summary(15), known);

    expect(live.listeners).toBe(324);
    expect(live.artists.map((a) => [a.artist, a.listeners])).toEqual([
      ['Grateful Dead', 20],
      ['Phish', 10],
    ]);
    expect(live.artists[0].topShow).toEqual({
      showUuid: SHOW,
      sourceUuid: SOURCE,
      displayDate: '1979-11-29',
      venueName: 'Cleveland Public Hall',
      isOnThisDay: true,
    });
  });

  it('uses the window the server reports, not a fixed 15 minutes', () => {
    expect(summarizeLiveListeners(summary(30), known).listeners).toBe(162);
  });

  it('drops artists the app does not know', () => {
    const live = summarizeLiveListeners(summary(15), known);

    expect(live.artists.map((a) => a.artist)).not.toContain(undefined);
    expect(live.artists).toHaveLength(2);
  });

  it('formats as an approximate whole number of people', () => {
    expect(formatListeners(323.6)).toBe('~324');
    expect(formatListeners(0.2)).toBe('~1');
  });
});
