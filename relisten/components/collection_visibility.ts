import type { CollectionResource } from '@/relisten/api/catalog/resources';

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
