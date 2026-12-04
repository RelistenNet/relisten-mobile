import { describe, expect, it } from 'vitest';
import { Source } from './source';
import { sortSources } from './source_sort';

function source(
  uuid: string,
  {
    provider,
    rating = 0,
    soundboard = false,
  }: { provider: string; rating?: number; soundboard?: boolean }
) {
  return Object.assign(Object.create(Source.prototype) as Source, {
    uuid,
    avgRatingWeighted: rating,
    isSoundboard: soundboard,
    taper: null,
    transferrer: null,
    source: null,
    linksRaw: JSON.stringify([{ provider, url: `https://example.com/${uuid}`, for_source: true }]),
  });
}

function sort(sources: Source[], favorites: string[] = [], downloaded: string[] = []) {
  return sortSources(sources as unknown as Realm.Results<Source>, {
    isFavorite: (_kind, uuid) => favorites.includes(uuid ?? ''),
    sourceHasOfflineTracks: (uuid) => downloaded.includes(uuid ?? ''),
  }).map((s) => s.uuid);
}

describe('sortSources', () => {
  const archive = source('archive', { provider: 'archive.org', rating: 9.5, soundboard: true });
  const phishin = source('phishin', { provider: 'phish.in', rating: 4 });

  it('sorts the phish.in source ahead of a better-rated Archive soundboard', () => {
    expect(sort([archive, phishin])).toEqual(['phishin', 'archive']);
  });

  it('keeps a favorited or downloaded Archive source first', () => {
    expect(sort([phishin, archive], ['archive'])).toEqual(['archive', 'phishin']);
    expect(sort([phishin, archive], [], ['archive'])).toEqual(['archive', 'phishin']);
  });
});
