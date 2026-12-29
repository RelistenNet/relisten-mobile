import Flex from '@/relisten/components/flex';
import { FavoriteObjectButton } from '@/relisten/components/favorite_icon_button';
import Plur from '@/relisten/components/plur';
import { CatalogRowDetails } from '@/relisten/components/catalog_row_details';
import {
  SectionedListItem,
  type SectionedListItemProps,
  type TouchableOpacityRef,
} from '@/relisten/components/sectioned_list_item';
import { PopularityIndicator } from '@/relisten/components/popularity_indicator';
import { Artist } from '@/relisten/realm/models/artist';
import { ArtistMetadataSummary } from '@/relisten/realm/models/artist_repo';
import { CachedCollection } from '@/relisten/realm/models/collection';
import { useQuery } from '@/relisten/realm/schema';
import { useArtistHasOfflineTracks, useFavoriteCatalogUuids } from '@/relisten/realm/root_services';
import { useGroupSegment } from '@/relisten/util/routes';
import { Link } from 'expo-router';
import React, { useMemo } from 'react';
import { CollectionLink } from '@/relisten/pages/collections/collection_links';
import { type collectionRow, collectionSections, type ArtistList } from './collection_rows';
import { useCollections } from '@/relisten/realm/models/collection_repo';
import type { NetworkBackedResults } from '@/relisten/realm/network_backed_results';
import { useFilters } from '@/relisten/components/filtering/filters';
import { ArtistSortKey } from '@/relisten/components/artist_filters';

/**
 * The artist row itself, without its link: the artist lists wrap it in a
 * `Link`, and search passes its own `onPress`.
 */
export const ArtistRow = React.forwardRef<
  TouchableOpacityRef,
  SectionedListItemProps & {
    artist: Artist;
    metadata: ArtistMetadataSummary;
    isTrendingSort?: boolean;
    /** The favorite heart at the end; search leaves it off. */
    showFavorite?: boolean;
  }
>(({ artist, metadata, isTrendingSort = false, showFavorite = true, ...pressable }, ref) => {
  const hasOfflineTracks = useArtistHasOfflineTracks(artist.uuid);

  return (
    <SectionedListItem ref={ref} {...pressable}>
      <Flex cn="items-center" full>
        <Flex column cn="flex-1 pr-3">
          <CatalogRowDetails
            title={artist.name}
            shows={metadata.shows}
            secondaryCount={<Plur word="tape" count={metadata.sources} />}
            hasOfflineTracks={hasOfflineTracks}
            popularity={
              <PopularityIndicator
                popularity={artist.popularity?.snapshot()}
                isTrendingSort={isTrendingSort}
              />
            }
          />
        </Flex>
        {showFavorite && <FavoriteObjectButton object={artist} />}
      </Flex>
    </SectionedListItem>
  );
});

ArtistRow.displayName = 'ArtistRow';

export type ArtistListEntry = Artist | ReturnType<typeof collectionRow>;

export function useArtistList(
  artists: NetworkBackedResults<Realm.Results<Artist>>,
  list: ArtistList
) {
  const collections = useCollections();
  const cached = useQuery(CachedCollection);
  const favoriteCollectionIds = useFavoriteCatalogUuids('collection');
  const { rows: collectionRows, favorites: favoriteCollections } = useMemo(
    () => collectionSections(collections.data ?? [], cached, favoriteCollectionIds, list),
    [collections.data, cached, favoriteCollectionIds, list]
  );

  // A missing or failed collections endpoint must not hide the artist list.
  const refresh = async (force?: boolean) => {
    await Promise.all([artists.refresh(force), collections.refresh(force)]);
  };

  return { ...artists, collectionRows, favoriteCollections, favoriteCollectionIds, refresh };
}

export function ArtistListItem({ item }: { item: ArtistListEntry }) {
  const groupSegment = useGroupSegment();
  const { filters } = useFilters<ArtistSortKey, ArtistListEntry>();

  const isTrendingSort = filters.some(
    (filter) => filter.active && filter.persistenceKey === ArtistSortKey.Trending
  );

  if ('collection' in item) {
    return (
      <CollectionLink
        collection={item.collection}
        popularity={
          <PopularityIndicator popularity={item.popularity} isTrendingSort={isTrendingSort} />
        }
      />
    );
  }

  const offline = filters.some(
    (f) => f.active && f.persistenceKey === ArtistSortKey.PlayableOffline
  );
  const metadata: ArtistMetadataSummary = {
    shows: item.showCount,
    sources: item.sourceCount,
  };

  return (
    <Link
      href={{
        pathname: `/relisten/tabs/${groupSegment}/[artistUuid]/`,
        params: { artistUuid: item.uuid, ...(offline ? { offlineFilter: '1' } : {}) },
      }}
      asChild
    >
      <ArtistRow artist={item} metadata={metadata} isTrendingSort={isTrendingSort} />
    </Link>
  );
}
