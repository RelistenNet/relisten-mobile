import { catalogPopularitySnapshot } from '@/relisten/realm/models/popularity';
import type { CollectionResource, CollectionSummary } from '@/relisten/api/catalog/resources';

export type ArtistList = 'featured' | 'all';

export function collectionsForArtistList<T extends Pick<CollectionResource, 'visibility'>>(
  collections: readonly T[],
  list: ArtistList
) {
  return collections.filter(({ visibility }) => {
    // Older catalog responses only contain featured collections.
    return (
      visibility === undefined ||
      visibility === 'featured' ||
      (list === 'all' && visibility === 'listed')
    );
  });
}

export function collectionTitle(collection: CollectionSummary) {
  return `${collection.name} Collection`;
}

export function collectionRow(collection: CollectionResource) {
  const name = collectionTitle(collection);
  return {
    uuid: collection.id,
    name,
    sortName: name,
    showCount: collection.show_count,
    popularity: catalogPopularitySnapshot(collection.popularity),
    collection,
  };
}
