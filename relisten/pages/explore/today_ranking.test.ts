import { describe, expect, it } from 'vitest';
import { rankTodayShows } from './today_ranking';

const show = (displayDate: string, plays?: number) => ({
  displayDate,
  popularity: plays === undefined ? null : { windows: { days30d: { plays } } },
});

describe('Today in History ranking', () => {
  it('ranks by 30-day plays and puts shows without popularity last', () => {
    const ranked = rankTodayShows([
      show('1977-11-29'),
      show('1998-11-29', 40),
      show('1979-11-29', 900),
      show('2003-11-29'),
    ]);

    expect(ranked.map((s) => s.displayDate)).toEqual([
      '1979-11-29',
      '1998-11-29',
      '2003-11-29',
      '1977-11-29',
    ]);
  });

  it('takes the limit after ranking', () => {
    const ranked = rankTodayShows([show('1990-11-29', 1), show('1991-11-29', 5)], 1);

    expect(ranked.map((s) => s.displayDate)).toEqual(['1991-11-29']);
  });
});
