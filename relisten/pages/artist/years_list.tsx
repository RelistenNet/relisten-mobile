import {
  FilteringOptions,
  FilteringProvider,
  useFilters,
} from '@/relisten/components/filtering/filters';
import { useMemo } from 'react';
import { Artist } from '@/relisten/realm/models/artist';
import Realm from 'realm';
import { Year } from '@/relisten/realm/models/year';
import {
  FilterableList,
  FilterableListProps,
} from '@/relisten/components/filtering/filterable_list';
import { useGroupSegment } from '@/relisten/util/routes';
import { useYearHasOfflineTracks } from '@/relisten/realm/root_services';
import { Link, useLocalSearchParams } from 'expo-router';
import { SectionedListItem } from '@/relisten/components/sectioned_list_item';
import { CatalogRowDetails } from '@/relisten/components/catalog_row_details';
import Plur from '@/relisten/components/plur';
import { useYearFilters, yearBrowse, YearFilterKey } from '@/relisten/pages/artist/years_filters';
import { YearsHeader } from '@/relisten/pages/artist/years_header';
import { PopularityIndicator } from '@/relisten/components/popularity_indicator';

type YearListItemProps = {
  isTrendingSort: boolean;
  offline: boolean;
  nextRoute: string;
  year: Year;
};

const YearListItem = ({ isTrendingSort, offline, nextRoute, year }: YearListItemProps) => {
  const hasOfflineTracks = useYearHasOfflineTracks(year.uuid);
  return (
    <Link
      href={{
        pathname: nextRoute,
        params: {
          artistUuid: year.artistUuid,
          yearUuid: year.uuid,
          ...(offline ? { offlineFilter: '1' } : {}),
        },
      }}
      asChild
    >
      <SectionedListItem>
        <CatalogRowDetails
          title={year.year}
          shows={year.showCount}
          secondaryCount={<Plur word="tape" count={year.sourceCount} />}
          hasOfflineTracks={hasOfflineTracks}
          popularity={
            <PopularityIndicator
              popularity={year.popularity?.snapshot()}
              isTrendingSort={isTrendingSort}
            />
          }
        />
      </SectionedListItem>
    </Link>
  );
};

type YearsListProps = {
  artist: Artist | null;
  years: Realm.Results<Year>;
  filterOptions: FilteringOptions<YearFilterKey>;
} & Omit<FilterableListProps<Year>, 'data' | 'renderItem'>;

export const YearsListContainer = (props: YearsListProps) => {
  const { offlineFilter } = useLocalSearchParams();
  const filters = useYearFilters(offlineFilter === '1');

  return (
    <FilteringProvider browse={yearBrowse} filters={filters} options={props.filterOptions}>
      <YearsList {...props} />
    </FilteringProvider>
  );
};

const YearsList = ({ artist, years, ...props }: YearsListProps) => {
  const groupSegment = useGroupSegment();
  const nextRoute = `/relisten/tabs/${groupSegment}/[artistUuid]/year/[yearUuid]/`;
  const { filters } = useFilters<YearFilterKey, Year>();
  const offline = filters.some(
    (f) => f.active && f.persistenceKey === YearFilterKey.PlayableOffline
  );
  const isTrendingSort = filters.some(
    (filter) => filter.active && filter.persistenceKey === YearFilterKey.Trending
  );
  const data = useMemo(() => {
    return [{ data: [...years] }];
  }, [years]);

  return (
    <FilterableList
      ListHeaderComponent={<YearsHeader artist={artist} />}
      data={data}
      renderItem={({ item: year }) => (
        <YearListItem
          offline={offline}
          isTrendingSort={isTrendingSort}
          nextRoute={nextRoute}
          year={year}
        />
      )}
      {...props}
    />
  );
};
