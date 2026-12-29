import { dateChoices, descending } from '@/relisten/components/filtering/catalog_sorts';
import { nativeMenuIcons as icons } from '@/relisten/components/menus/native_menu_icons';
import { Link, Stack, useLocalSearchParams } from 'expo-router';
import { openBrowserAsync } from 'expo-web-browser';
import { Fragment } from 'react';
import { TouchableOpacity, View } from 'react-native';
import type {
  CollectionArtist,
  CollectionResource,
  CollectionYear,
} from '@/relisten/api/catalog/resources';
import { CatalogRowDetails } from '@/relisten/components/catalog_row_details';
import { FilterableList } from '@/relisten/components/filtering/filterable_list';
import { Filter, FilteringProvider, SortDirection } from '@/relisten/components/filtering/filters';
import { FavoriteHeaderButtons } from '@/relisten/components/header_buttons';
import { ItemSeparator } from '@/relisten/components/item_separator';
import Plur from '@/relisten/components/plur';
import { RefreshContextProvider } from '@/relisten/components/refresh_context';
import { RelistenLink } from '@/relisten/components/relisten_link';
import { RelistenText } from '@/relisten/components/relisten_text';
import { SectionHeader } from '@/relisten/components/section_header';
import { SectionedListItem } from '@/relisten/components/sectioned_list_item';
import { collectionTitle } from '@/relisten/components/collection_rows';
import { CollectionArtistLink } from '@/relisten/pages/collections/collection_links';
import { CollectionStatus } from '@/relisten/pages/collections/collection_status';
import { useCollection } from '@/relisten/realm/models/collection_repo';
import { useGroupSegment } from '@/relisten/util/routes';

const TOP_ARTISTS = 5;

type YearRow = CollectionYear & { uuid: string };

const filters: Filter<'year' | 'shows' | 'artists' | 'search', YearRow>[] = [
  {
    persistenceKey: 'year',
    title: 'Date',
    active: true,
    sortDirection: SortDirection.Ascending,
    sort: (rows) => rows.sort((a, b) => a.year - b.year),
  },
  {
    persistenceKey: 'shows',
    title: 'Shows',
    active: false,
    sortDirection: SortDirection.Descending,
    sort: (rows) => rows.sort((a, b) => a.show_count - b.show_count || a.year - b.year),
  },
  {
    persistenceKey: 'artists',
    title: 'Artists',
    active: false,
    sortDirection: SortDirection.Descending,
    sort: (rows) => rows.sort((a, b) => a.artist_count - b.artist_count || a.year - b.year),
  },
  {
    persistenceKey: 'search',
    title: 'Search',
    active: false,
    searchFilter: (row, text) => String(row.year).includes(text.trim()),
  },
];

export default function CollectionPage() {
  const { collectionUuid } = useLocalSearchParams<{ collectionUuid: string }>();
  const group = useGroupSegment();
  const { summary, artists, years, results } = useCollection(collectionUuid);
  const rows = (years.data ?? []).map((row) => ({ ...row, uuid: String(row.year) }));
  return (
    <RefreshContextProvider networkBackedResults={results}>
      <Stack.Screen
        options={{ title: summary.data ? collectionTitle(summary.data) : 'Collection' }}
      />
      {summary.data && (
        <FavoriteHeaderButtons
          favorite={{ targetKind: 'collection', catalogId: summary.data.id }}
        />
      )}
      <FilteringProvider
        browse={{
          noun: 'year',
          searchPlaceholder: 'Search years',
          groups: [
            dateChoices('year'),
            [
              descending('shows', 'Most shows', icons.show),
              descending('artists', 'Most artists', icons.artist),
            ],
          ],
        }}
        filters={filters}
        options={{ persistence: { key: `collections/${collectionUuid}/years` } }}
      >
        <FilterableList
          data={[{ data: rows }]}
          ListHeaderComponent={
            <>
              {summary.data ? (
                <CollectionDescription summary={summary.data} />
              ) : (
                <CollectionStatus results={summary} rows={2} />
              )}
              {artists.data ? (
                <CollectionArtists collectionUuid={collectionUuid} artists={artists.data} />
              ) : (
                <CollectionStatus results={artists} rows={3} />
              )}
              <SectionHeader title="Years" />
            </>
          }
          renderItem={({ item }) => (
            <Link
              asChild
              href={{
                pathname: `/relisten/tabs/${group}/collection/[collectionUuid]/[year]`,
                params: { collectionUuid, year: String(item.year) },
              }}
            >
              <SectionedListItem>
                <CatalogRowDetails
                  title={item.year}
                  shows={item.show_count}
                  secondaryCount={<Plur word="artist" count={item.artist_count} />}
                />
              </SectionedListItem>
            </Link>
          )}
        />
      </FilteringProvider>
    </RefreshContextProvider>
  );
}

function CollectionDescription({ summary }: { summary: CollectionResource }) {
  return (
    <View className="px-4 py-3">
      <RelistenText>{summary.description}</RelistenText>
      {summary.links?.map((link) => (
        <TouchableOpacity
          key={link.url}
          accessibilityRole="link"
          className="pt-2"
          onPress={() => openBrowserAsync(link.url)}
        >
          <RelistenLink className="font-semibold text-relisten-blue-400">{link.label}</RelistenLink>
        </TouchableOpacity>
      ))}
      <RelistenText className="pt-2 text-gray-400">
        <Plur word="show" count={summary.show_count} /> ·{' '}
        <Plur word="artist" count={summary.artist_count} />
      </RelistenText>
    </View>
  );
}
function CollectionArtists({
  collectionUuid,
  artists,
}: {
  collectionUuid: string;
  artists: CollectionArtist[];
}) {
  const group = useGroupSegment();
  const hasMoreArtists = artists.length > TOP_ARTISTS;

  if (!artists.length) return null;
  return (
    <View>
      <SectionHeader
        title={hasMoreArtists ? 'Top Artists' : 'Artists'}
        seeAll={
          hasMoreArtists
            ? {
                pathname: `/relisten/tabs/${group}/collection/[collectionUuid]/artists`,
                params: { collectionUuid },
              }
            : undefined
        }
        seeAllLabel="See all artists"
      />
      {artists.slice(0, TOP_ARTISTS).map((artist, index) => (
        <Fragment key={artist.artist_id}>
          {index > 0 && <ItemSeparator />}
          <CollectionArtistLink artist={artist} />
        </Fragment>
      ))}
    </View>
  );
}
