import { expect, it } from 'vitest';
import { popularityPlaysLabel, popularSortValue } from '@/relisten/realm/models/popularity';
import { yearlyPlays } from '@/relisten/search/search_test_fixtures';
import { collectionRow, collectionsForArtistList } from './collection_rows';

it('keeps listed collections in View All and search-only collections out of both artist lists', () => {
  const featured = { visibility: 'featured' } as const;
  const listed = { visibility: 'listed' } as const;
  const collections = [featured, listed, { visibility: 'search_only' }] as const;

  expect(collectionsForArtistList(collections, 'featured')).toEqual([featured]);
  expect(collectionsForArtistList(collections, 'all')).toEqual([featured, listed]);
});

it('keeps collections featured when an older API omits visibility', () => {
  expect(collectionsForArtistList([{}], 'featured')).toEqual([{}]);
});

it('uses the same plays for the collection label and Popular sort and keeps its Trending score', () => {
  const collection = {
    id: 'collection_6p2jj574kf9ctskscveyefwd3n' as const,
    slug: 'nyctaper',
    name: 'NYCTaper',
    show_count: 1285,
    artist_count: 641,
    description: '',
  };
  const row = collectionRow({
    ...collection,
    popularity: { ...yearlyPlays(16363), momentum_score: 0.78 },
  });

  expect(popularSortValue(row.popularity)).toBe(16363);
  expect(popularityPlaysLabel(row.popularity)).toBe('16.4k 1y');
  expect(row.popularity?.momentumScore).toBe(0.78);
  expect(popularSortValue(collectionRow(collection).popularity)).toBe(0);
});
