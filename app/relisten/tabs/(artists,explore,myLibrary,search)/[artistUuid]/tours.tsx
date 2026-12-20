import { sortByName } from '@/relisten/components/filtering/browse_sort';
import { dateChoices, nameAndShowChoices } from '@/relisten/components/filtering/catalog_sorts';
import { useArtistTours } from '@/relisten/realm/models/tour_repo';
import Flex from '@/relisten/components/flex';
import { RefreshContextProvider } from '@/relisten/components/refresh_context';
import { SubtitleRow, SubtitleText } from '@/relisten/components/row_subtitle';
import RowTitle from '@/relisten/components/row_title';
import { DisappearingHeaderScreen } from '@/relisten/components/screens/disappearing_title_screen';
import { SectionedListItem } from '@/relisten/components/sectioned_list_item';
import { Link, useLocalSearchParams, useNavigation } from 'expo-router';
import {
  FilterableList,
  FilterableListProps,
} from '@/relisten/components/filtering/filterable_list';
import { RelistenText } from '@/relisten/components/relisten_text';
import Plur from '@/relisten/components/plur';
import {
  Filter,
  FilteringOptions,
  FilteringProvider,
  SortDirection,
} from '@/relisten/components/filtering/filters';
import { Tour } from '@/relisten/realm/models/tour';
import dayjs from 'dayjs';
import { useEffect } from 'react';
import { useGroupSegment } from '@/relisten/util/routes';
import { useFavoriteCatalogUuids } from '@/relisten/realm/root_services';
import { FavoriteObjectButton } from '@/relisten/components/favorite_icon_button';

export default function Page() {
  const navigation = useNavigation();
  const { artistUuid } = useLocalSearchParams();
  const results = useArtistTours(String(artistUuid));
  const { data } = results;

  useEffect(() => {
    navigation.setOptions({
      title: 'Tours',
    });
  }, []);

  return (
    <RefreshContextProvider networkBackedResults={results}>
      <DisappearingHeaderScreen
        ScrollableComponent={TourList}
        tours={Array.from(data.tours)}
        filterOptions={{
          persistence: { key: ['artists', artistUuid, 'tours'].join('/') },
        }}
      />
    </RefreshContextProvider>
  );
}

interface TourListItemProps {
  tour: Tour;
}

const TourListItem = ({ tour }: TourListItemProps) => {
  const groupSegment = useGroupSegment();
  const startDate = tour.startDate ? dayjs(tour.startDate).format('YYYY-MM-DD') : undefined;
  const endDate = tour.endDate ? dayjs(tour.endDate).format('YYYY-MM-DD') : undefined;
  const dateRange = startDate && endDate ? `${startDate} - ${endDate}` : (startDate ?? endDate);

  return (
    <Link
      href={{
        pathname: `/relisten/tabs/${groupSegment}/[artistUuid]/tour/[tourUuid]/` as const,
        params: {
          artistUuid: tour.artistUuid,
          tourUuid: tour.uuid,
        },
      }}
      asChild
    >
      <SectionedListItem>
        <Flex className="items-center justify-between" full>
          <Flex className="min-w-0 flex-1 pr-3" column>
            <RowTitle>{tour.name}</RowTitle>
            {dateRange && (
              <SubtitleRow>
                <SubtitleText>{dateRange}</SubtitleText>
              </SubtitleRow>
            )}
          </Flex>
          <FavoriteObjectButton object={tour} />
        </Flex>
      </SectionedListItem>
    </Link>
  );
};

interface TourHeaderProps {
  tours: Tour[];
}

const TourHeader = ({ tours }: TourHeaderProps) => {
  return (
    <>
      <RelistenText className="w-full py-2 text-center text-4xl font-bold text-white">
        Tours
      </RelistenText>
      <RelistenText className="text-l w-full pb-2 text-center italic text-gray-400">
        <Plur word="Tour" count={tours.length} />
      </RelistenText>
    </>
  );
};

export enum TourFilterKey {
  Library = 'library',
  Name = 'name',
  Date = 'date',
  Shows = 'shows',
  Search = 'search',
}

function byStartDate(a: Tour, b: Tour) {
  return (
    (a.startDate?.getTime() ?? -Infinity) - (b.startDate?.getTime() ?? -Infinity) ||
    a.uuid.localeCompare(b.uuid)
  );
}

const tourFilters = (isFavorite: (uuid: string) => boolean): Filter<TourFilterKey, Tour>[] => [
  {
    persistenceKey: TourFilterKey.Library,
    title: 'My Library',
    active: false,
    filter: (tour) => isFavorite(tour.uuid),
  },
  {
    persistenceKey: TourFilterKey.Name,
    title: 'Name',
    sortDirection: SortDirection.Ascending,
    active: true,
    isNumeric: false,
    sort: sortByName((tour) => tour.name),
  },
  {
    persistenceKey: TourFilterKey.Date,
    title: 'Date',
    active: false,
    sortDirection: SortDirection.Descending,
    sort: (tours) => tours.sort(byStartDate),
  },
  {
    persistenceKey: TourFilterKey.Shows,
    title: 'Shows',
    active: false,
    sortDirection: SortDirection.Descending,
    sort: (tours) => tours.sort((a, b) => a.showCount - b.showCount || byStartDate(a, b)),
  },
  {
    persistenceKey: TourFilterKey.Search,
    title: 'Search',
    active: false,
    searchFilter: (tour, text) => tour.name.toLowerCase().includes(text.trim().toLowerCase()),
  },
];

interface TourListProps {
  tours: Tour[];
  filterOptions: FilteringOptions<TourFilterKey>;
}

const TourList = ({
  tours,
  filterOptions,
}: TourListProps & Omit<FilterableListProps<Tour>, 'data' | 'renderItem'>) => {
  const favorites = useFavoriteCatalogUuids('tour');
  const filters = tourFilters((uuid) => favorites.has(uuid));

  return (
    <FilteringProvider
      browse={{
        noun: 'tour',
        searchPlaceholder: 'Search tours',
        groups: [
          ...nameAndShowChoices(TourFilterKey.Name, TourFilterKey.Shows),
          dateChoices(TourFilterKey.Date),
        ],
      }}
      filters={filters}
      options={filterOptions}
    >
      <FilterableList
        ListHeaderComponent={<TourHeader tours={tours} />}
        data={[{ data: tours }]}
        renderItem={({ item }) => {
          return <TourListItem tour={item} />;
        }}
      />
    </FilteringProvider>
  );
};
