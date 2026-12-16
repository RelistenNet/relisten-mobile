import { Link, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import type { CollectionArtist } from '@/relisten/api/catalog/resources';
import { decodeUuidCatalogId } from '@/relisten/api/catalog/identity';
import { RefreshContextProvider } from '@/relisten/components/refresh_context';
import { RelistenButton } from '@/relisten/components/relisten_button';
import { RelistenFlatList } from '@/relisten/components/relisten_flat_list';
import { RelistenText } from '@/relisten/components/relisten_text';
import { SectionHeader } from '@/relisten/components/section_header';
import { SectionedListItem } from '@/relisten/components/sectioned_list_item';
import { CollectionStatus } from '@/relisten/pages/collections/collection_status';
import { useCollection } from '@/relisten/realm/models/collection_repo';
import { useGroupSegment } from '@/relisten/util/routes';

export default function CollectionPage() {
  const { collectionUuid } = useLocalSearchParams<{ collectionUuid: string }>();
  const group = useGroupSegment();
  const results = useCollection(collectionUuid);
  const { summary, artists, years } = results.data;
  const [expanded, setExpanded] = useState(false);
  if (!summary || !artists || !years) return <CollectionStatus results={results} />;

  if (expanded) {
    return (
      <RefreshContextProvider networkBackedResults={results}>
        <Stack.Screen options={{ title: summary.name }} />
        <RelistenFlatList
          data={artists.map((artist) => ({ ...artist, id: artist.artist_id }))}
          pullToRefresh
          ListHeaderComponent={
            <RelistenButton
              className="mx-4 my-2"
              intent="outline"
              onPress={() => setExpanded(false)}
            >
              Back to years
            </RelistenButton>
          }
          renderItem={({ item }) => <ArtistLink artist={item} />}
        />
      </RefreshContextProvider>
    );
  }

  return (
    <RefreshContextProvider networkBackedResults={results}>
      <Stack.Screen options={{ title: summary.name }} />
      <RelistenFlatList
        data={years.map((row) => ({ ...row, id: String(row.year) }))}
        pullToRefresh
        ListHeaderComponent={
          <View>
            <View className="gap-2 px-4 py-4">
              <RelistenText>{summary.description}</RelistenText>
              <RelistenText className="text-gray-400">
                {summary.show_count.toLocaleString()} shows ·{' '}
                {summary.artist_count.toLocaleString()} artists
              </RelistenText>
            </View>
            <SectionHeader title={artists.length <= 10 ? 'Artists' : 'Top Artists'} />
            {artists.slice(0, 10).map((artist) => (
              <ArtistLink artist={artist} key={artist.artist_id} />
            ))}
            {artists.length > 10 && (
              <RelistenButton
                className="mx-4 my-2"
                intent="outline"
                onPress={() => setExpanded(true)}
              >
                {`View all ${artists.length} artists`}
              </RelistenButton>
            )}
            <SectionHeader title="Years" />
          </View>
        }
        renderItem={({ item }) => (
          <Link
            asChild
            href={{
              pathname: `/relisten/tabs/${group}/collection/[collectionUuid]/[year]`,
              params: { collectionUuid, year: item.id },
            }}
          >
            <SectionedListItem cn="flex-row items-center justify-between py-3">
              <RelistenText className="text-lg font-semibold">{item.year}</RelistenText>
              <RelistenText className="text-gray-400">
                {item.show_count} {item.show_count === 1 ? 'show' : 'shows'} &middot;{' '}
                {item.artist_count} {item.artist_count === 1 ? 'artist' : 'artists'} &rsaquo;
              </RelistenText>
            </SectionedListItem>
          </Link>
        )}
      />
    </RefreshContextProvider>
  );
}

function ArtistLink({ artist }: { artist: CollectionArtist }) {
  const group = useGroupSegment();
  return (
    <Link
      asChild
      href={{
        pathname: `/relisten/tabs/${group}/[artistUuid]/`,
        params: {
          artistUuid: decodeUuidCatalogId(artist.artist_id, 'artist'),
        },
      }}
    >
      <SectionedListItem cn="flex-row items-center justify-between">
        <RelistenText className="flex-1 font-semibold">{artist.name}</RelistenText>
        <RelistenText className="text-gray-400">{artist.show_count} &rsaquo;</RelistenText>
      </SectionedListItem>
    </Link>
  );
}
