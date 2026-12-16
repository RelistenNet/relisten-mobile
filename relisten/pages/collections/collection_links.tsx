import { Link } from 'expo-router';
import { View } from 'react-native';
import { decodeUuidCatalogId } from '@/relisten/api/catalog/identity';
import { SectionHeader } from '@/relisten/components/section_header';
import { SectionedListItem } from '@/relisten/components/sectioned_list_item';
import { RelistenText } from '@/relisten/components/relisten_text';
import type { CollectionResource } from '@/relisten/api/catalog/resources';
import { useGroupSegment } from '@/relisten/util/routes';

export function CollectionLinks({ data }: { data: CollectionResource[] | undefined }) {
  const group = useGroupSegment();
  if (!data?.length) return null;
  return (
    <View>
      <SectionHeader title="Collections" />
      {data.map((entry) => (
        <Link
          key={entry.id}
          asChild
          href={{
            pathname: `/relisten/tabs/${group}/collection/[collectionUuid]/`,
            params: {
              collectionUuid: decodeUuidCatalogId(entry.id, 'collection'),
            },
          }}
        >
          <SectionedListItem cn="flex-row items-center justify-between py-3">
            <RelistenText className="font-semibold">{entry.name}</RelistenText>
            <RelistenText className="text-gray-400">
              {entry.show_count.toLocaleString()} shows &rsaquo;
            </RelistenText>
          </SectionedListItem>
        </Link>
      ))}
    </View>
  );
}
