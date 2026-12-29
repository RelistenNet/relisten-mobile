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

type CollectionRowData = CollectionSummary & Pick<CollectionResource, 'popularity'>;

export function collectionRow(collection: CollectionRowData) {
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

/** Explicit saves survive changes in browse visibility and temporary catalog outages. */
export function collectionSections(
  collections: readonly CollectionResource[],
  cached: Iterable<CollectionSummary>,
  favoriteIds: ReadonlySet<string>,
  list: ArtistList
) {
  const saved = new Map<string, CollectionRowData>();
  for (const item of [...cached, ...collections]) {
    if (favoriteIds.has(item.id)) {
      saved.set(item.id, item);
    }
  }

  const favorites = [...saved.values()].map(collectionRow);
  const browse = collectionsForArtistList(collections, list)
    .filter((item) => !favoriteIds.has(item.id))
    .map(collectionRow);
  return { favorites, rows: list === 'all' ? [...browse, ...favorites] : browse };
}
