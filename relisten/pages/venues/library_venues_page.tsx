import { sortByName } from '@/relisten/components/filtering/browse_sort';
import { nameAndShowChoices } from '@/relisten/components/filtering/catalog_sorts';
import { RefreshContextProvider } from '@/relisten/components/refresh_context';
import { FavoriteTargetButton } from '@/relisten/components/favorite_icon_button';
import {
  Filter,
  FilteringProvider,
  searchForSubstring,
  SortDirection,
} from '@/relisten/components/filtering/filters';
import {
  FilterableList,
  FilterableListProps,
} from '@/relisten/components/filtering/filterable_list';
import Flex from '@/relisten/components/flex';
import Plur from '@/relisten/components/plur';
import { RelistenText } from '@/relisten/components/relisten_text';
import { SubtitleRow, SubtitleText } from '@/relisten/components/row_subtitle';
import RowTitle from '@/relisten/components/row_title';
import { DisappearingHeaderScreen } from '@/relisten/components/screens/disappearing_title_screen';
import { SectionedListItem } from '@/relisten/components/sectioned_list_item';
import {
  normalizedVenueAliases,
  normalizedVenueLocation,
} from '@/relisten/components/venue_presenters';
import type { RelistenApiClient } from '@/relisten/api/client';
import { useNetworkOnlyResults } from '@/relisten/realm/network_backed_behavior_hooks';
import { useFavoriteVenues } from '@/relisten/library/favorite_hooks';
import { useGroupSegment } from '@/relisten/util/routes';
import { Link, useNavigation } from 'expo-router';
import { useEffect, useMemo } from 'react';
import { View } from 'react-native';

interface VenueListItem {
  uuid: string;
  venue?: {
    id: string;
    name: string;
    globalShowCount: number;
    city?: string | null;
    region?: string | null;
    country?: string | null;
    names: Iterable<{ name: string }>;
  };
}

enum LibraryVenueFilterKey {
  Name = 'name',
  Shows = 'shows',
  Search = 'search',
}

const filters: Filter<LibraryVenueFilterKey, VenueListItem>[] = [
  {
    persistenceKey: LibraryVenueFilterKey.Name,
    title: 'Name',
    sortDirection: SortDirection.Ascending,
    active: true,
    sort: sortByName((item) => item.venue?.name ?? item.uuid),
  },
  {
    persistenceKey: LibraryVenueFilterKey.Shows,
    title: '# of Shows',
    sortDirection: SortDirection.Descending,
    active: false,
    sort: sortByName(
      (item) => item.venue?.name ?? item.uuid,
      (item) => item.venue?.globalShowCount ?? -1
    ),
  },
  {
    persistenceKey: LibraryVenueFilterKey.Search,
    title: 'Search',
    active: false,
    searchFilter: (item, searchText) => {
      const search = searchText.toLowerCase();
      return (
        searchForSubstring(item.venue?.name, search) ||
        searchForSubstring(normalizedVenueLocation(item.venue), search) ||
        searchForSubstring(normalizedVenueAliases(item.venue), search) ||
        searchForSubstring(item.uuid, search)
      );
    },
  },
];

function VenueRow({ item }: { item: VenueListItem }) {
  const groupSegment = useGroupSegment();
  const location = normalizedVenueLocation(item.venue);
  const content = (
    <SectionedListItem>
      <Flex className="items-center justify-between" full>
        <Flex className="min-w-0 flex-1 pr-3" column>
          <RowTitle>{item.venue?.name ?? 'Venue unavailable'}</RowTitle>
          <SubtitleRow>
            <SubtitleText>{item.venue ? location : item.uuid}</SubtitleText>
            {item.venue && (
              <SubtitleText>
                <Plur word="show" count={item.venue.globalShowCount} />
              </SubtitleText>
            )}
          </SubtitleRow>
        </Flex>
        <FavoriteTargetButton targetKind="venue" catalogId={item.uuid} />
      </Flex>
    </SectionedListItem>
  );

  if (!item.venue) return content;

  return (
    <Link
      href={{
        pathname: `/relisten/tabs/${groupSegment}/venue/[venueId]/` as const,
        params: { venueId: item.venue.id },
      }}
      asChild
    >
      {content}
    </Link>
  );
}

function VenueList({
  venues,
  library,
  ...props
}: { venues: VenueListItem[]; library: boolean } & Omit<
  FilterableListProps<VenueListItem>,
  'data' | 'renderItem'
>) {
  return (
    <FilteringProvider
      browse={{
        noun: 'venue',
        searchPlaceholder: 'Search venues or cities',
        groups: nameAndShowChoices(LibraryVenueFilterKey.Name, LibraryVenueFilterKey.Shows),
      }}
      filters={filters}
      options={{ persistence: { key: library ? 'myLibrary/venues' : 'explore/venues' } }}
    >
      <FilterableList
        {...props}
        data={[{ data: venues }]}
        renderItem={({ item }) => <VenueRow item={item} />}
        ListHeaderComponent={
          <View className="w-full py-2">
            <RelistenText className="w-full text-center text-4xl font-bold text-white">
              Venues
            </RelistenText>
            <RelistenText className="text-l w-full text-center italic text-gray-400">
              <Plur word="venue" count={venues.length} />
              {library ? ' in My Library' : ''}
            </RelistenText>
          </View>
        }
        nonIdealState={{
          noData: library
            ? {
                title: 'No Venues in My Library',
                description: 'Tap the heart on a venue to add it here.',
              }
            : { title: 'No venues available', description: 'Try again when connected.' },
        }}
      />
    </FilteringProvider>
  );
}

export default function VenuesPage() {
  return useGroupSegment() === '(explore)' ? <AllVenuesPage /> : <LibraryVenuesPage />;
}

function fetchAllVenues(api: RelistenApiClient, force: boolean) {
  return api.allVenues({ force });
}

function AllVenuesPage() {
  const results = useNetworkOnlyResults('allVenues', fetchAllVenues);
  const venues = useMemo(
    () =>
      results.data?.map((venue) => ({
        uuid: venue.id,
        venue: { ...venue, globalShowCount: venue.global_show_count },
      })) ?? [],
    [results.data]
  );
  return (
    <RefreshContextProvider networkBackedResults={results}>
      <DisappearingHeaderScreen ScrollableComponent={VenueList} library={false} venues={venues} />
    </RefreshContextProvider>
  );
}

function LibraryVenuesPage() {
  const navigation = useNavigation();
  const results = useFavoriteVenues();

  useEffect(() => {
    navigation.setOptions({ title: 'My Venues' });
  }, [navigation]);

  return (
    <RefreshContextProvider networkBackedResults={results}>
      <DisappearingHeaderScreen ScrollableComponent={VenueList} library venues={results.data} />
    </RefreshContextProvider>
  );
}
