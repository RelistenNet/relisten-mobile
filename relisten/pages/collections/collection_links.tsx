import { Link } from 'expo-router';
import { decodeUuidCatalogId } from '@/relisten/api/catalog/identity';
import type { CollectionSummary } from '@/relisten/api/catalog/resources';
import { CatalogRowDetails } from '@/relisten/components/catalog_row_details';
import Plur from '@/relisten/components/plur';
import { SectionedListItem } from '@/relisten/components/sectioned_list_item';
import { useGroupSegment } from '@/relisten/util/routes';

export function collectionTitle(collection: CollectionSummary) {
  return `${collection.name} Collection`;
}

export function CollectionLink({
  collection,
}: {
  collection: CollectionSummary;
}) {
  const group = useGroupSegment();
  return (
    <Link
      asChild
      href={{
        pathname: `/relisten/tabs/${group}/collection/[collectionUuid]/`,
        params: { collectionUuid: decodeUuidCatalogId(collection.id, 'collection') },
      }}
    >
      <SectionedListItem>
        <CatalogRowDetails
          title={collectionTitle(collection)}
          shows={collection.show_count}
          secondaryCount={<Plur word="artist" count={collection.artist_count} />}
        />
      </SectionedListItem>
    </Link>
  );
}
