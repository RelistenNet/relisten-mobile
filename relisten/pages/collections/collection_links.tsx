import type { ReactNode } from 'react';
import { collectionTitle } from '@/relisten/components/collection_rows';
import { Link } from 'expo-router';
import { decodeUuidCatalogId } from '@/relisten/api/catalog/identity';
import type { CollectionArtist, CollectionSummary } from '@/relisten/api/catalog/resources';
import { FavoriteTargetButton } from '@/relisten/components/favorite_icon_button';
import Flex from '@/relisten/components/flex';
import { CatalogRowDetails } from '@/relisten/components/catalog_row_details';
import Plur from '@/relisten/components/plur';
import { SectionedListItem } from '@/relisten/components/sectioned_list_item';
import { useGroupSegment } from '@/relisten/util/routes';

export function CollectionLink({
  collection,
  popularity,
  onPress,
}: {
  collection: CollectionSummary;
  popularity?: ReactNode;
  onPress?: () => void;
}) {
  const group = useGroupSegment();
  return (
    <Link
      asChild
      onPress={onPress}
      href={{
        pathname: `/relisten/tabs/${group}/collection/[collectionUuid]/`,
        params: { collectionUuid: decodeUuidCatalogId(collection.id, 'collection') },
      }}
    >
      <SectionedListItem>
        <Flex cn="items-center" full>
          <Flex column cn="flex-1 pr-3">
            <CatalogRowDetails
              title={collectionTitle(collection)}
              shows={collection.show_count}
              popularity={popularity}
              secondaryCount={<Plur word="artist" count={collection.artist_count} />}
            />
          </Flex>
          <FavoriteTargetButton targetKind="collection" catalogId={collection.id} />
        </Flex>
      </SectionedListItem>
    </Link>
  );
}

export function CollectionArtistLink({ artist }: { artist: CollectionArtist }) {
  const group = useGroupSegment();
  return (
    <Link
      asChild
      href={{
        pathname: `/relisten/tabs/${group}/[artistUuid]/`,
        params: { artistUuid: decodeUuidCatalogId(artist.artist_id, 'artist') },
      }}
    >
      <SectionedListItem>
        <CatalogRowDetails title={artist.name} shows={artist.show_count} />
      </SectionedListItem>
    </Link>
  );
}
