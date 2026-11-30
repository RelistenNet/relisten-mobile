import { describe, expect, it } from 'vitest';
import { rankNewForYou } from './new_for_you_ranking';

// Server order: newest upload first.
const uploads = [
  { id: 'deadstein-1', artist: 'deadstein' },
  { id: 'deadstein-2', artist: 'deadstein' },
  { id: 'goose-1', artist: 'goose' },
  { id: 'deadstein-3', artist: 'deadstein' },
  { id: 'phish-1', artist: 'phish' },
  { id: 'unknown', artist: undefined },
  { id: 'phish-2', artist: 'phish' },
  { id: 'deadstein-4', artist: 'deadstein' },
];
const artistOf = (show: (typeof uploads)[number]) => show.artist;
const ids = (shows: typeof uploads) => shows.map((show) => show.id);

describe('New for you ranking', () => {
  it('puts your artists first, then one per other artist', () => {
    const ranked = rankNewForYou(uploads, artistOf, new Set(['phish']), 10);

    expect(ids(ranked)).toEqual(['phish-1', 'phish-2', 'deadstein-1', 'goose-1']);
  });

  it('caps a bulk import by one of your artists at three cards', () => {
    const ranked = rankNewForYou(uploads, artistOf, new Set(['deadstein']), 10);

    expect(ids(ranked)).toEqual([
      'deadstein-1',
      'deadstein-2',
      'deadstein-3',
      'goose-1',
      'phish-1',
    ]);
  });

  it('keeps a bulk import to one card for a listener with no history', () => {
    const ranked = rankNewForYou(uploads, artistOf, new Set(), 10);

    expect(ids(ranked)).toEqual(['deadstein-1', 'goose-1', 'phish-1']);
  });

  it('applies the limit after ranking', () => {
    const ranked = rankNewForYou(uploads, artistOf, new Set(['goose']), 2);

    expect(ids(ranked)).toEqual(['goose-1', 'deadstein-1']);
  });
});
