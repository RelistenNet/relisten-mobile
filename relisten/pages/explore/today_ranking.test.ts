import { describe, expect, it } from 'vitest';
import { rankTodayShows } from './today_ranking';

const show = (displayDate: string, plays1y?: number, plays30d = 0) => ({
  displayDate,
  popularity:
    plays1y === undefined
      ? null
      : { windows: { days1y: { plays: plays1y }, days30d: { plays: plays30d } } },
});

describe('Today in History ranking', () => {
  it('ranks by the year of plays the cards show, not the last 30 days', () => {
    const ranked = rankTodayShows([
      show('1977-11-29'),
      show('1998-11-29', 16_000, 10),
      show('1979-11-29', 2_000, 900),
      show('2003-11-29'),
    ]);

    expect(ranked.map((s) => s.displayDate)).toEqual([
      '1998-11-29',
      '1979-11-29',
      '2003-11-29',
      '1977-11-29',
    ]);
  });

  it('takes the limit after ranking', () => {
    const ranked = rankTodayShows([show('1990-11-29', 1), show('1991-11-29', 5)], 1);

    expect(ranked.map((s) => s.displayDate)).toEqual(['1991-11-29']);
  });
});
