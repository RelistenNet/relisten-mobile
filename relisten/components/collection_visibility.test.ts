import { expect, it } from 'vitest';
import { collectionsForArtistList } from './collection_visibility';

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
