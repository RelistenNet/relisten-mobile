import { ListRenderItem } from '@shopify/flash-list';
import React, { ReactNode, useMemo } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { Popularity, popularSortValue, type PopularitySnapshot } from '../realm/models/popularity';
import { Show } from '../realm/models/show';
import { FilterableList, FilterableListProps } from './filtering/filterable_list';
import {
  Filter,
  FilteringOptions,
  FilteringProvider,
  searchForSubstring,
  SortDirection,
  useFilters,
} from './filtering/filters';
import { type BrowseOptions, sortByScoreThenDate } from './filtering/browse_sort';
import { dateChoices, descending } from './filtering/catalog_sorts';
import { nativeMenuIcons as icons } from './menus/native_menu_icons';
import { offlineSoundboard, type OfflinePreference } from '../realm/models/source_selection';
import { Source } from '../realm/models/source';
import { SourceRecording } from '../realm/models/catalog';
import { useRealm } from '../realm/schema';
import Flex from './flex';
import Plur from './plur';
import { RelistenText } from './relisten_text';
import { SubtitleRow, SubtitleText } from './row_subtitle';
import RowTitle from './row_title';
import {
  SectionedListItem,
  type SectionedListItemProps,
  type TouchableOpacityRef,
} from './sectioned_list_item';
import { SourceTrackSucceededIndicator } from './source/source_track_offline_indicator';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import colors from 'tailwindcss/colors';
import { DownloadedOnlyLinksContext, ShowLink } from '@/relisten/util/push_show';
import { PopularityIndicator } from '@/relisten/components/popularity_indicator';
import {
  useLibraryShowCatalogUuids,
  useOfflineCatalogUuids,
  useShowHasOfflineTracks,
} from '@/relisten/realm/root_services';
import { useFavorite } from '@/relisten/library/favorite_hooks';
import {
  showVenueLabel,
  showVenueLocation,
  showVenueName,
} from '@/relisten/components/venue_presenters';

interface ShowListItemProps {
  show: Show;
  children?: ReactNode;
}

interface ShowListItemViewProps extends ShowListItemProps {
  isTrendingSort: boolean;
  preferOffline?: OfflinePreference;
  venueLineCount: number;
  popularity?: PopularitySnapshot;
  /** Names the artist under the date, for lists that mix artists. */
  showArtist?: boolean;
}

/**
 * What a show row prints. A show on the device supplies it through
 * `showRowFields`; a search result builds it from the catalog's response.
 */
export interface ShowRowFields {
  uuid: string;
  displayDate: string;
  hasSoundboardSource: boolean;
  /** 0 when unrated. */
  avgRating: number;
  venueLabel: string;
  sourceCount: number;
  avgDurationLabel?: string;
}

export function showRowFields(show: Show): ShowRowFields {
  return {
    uuid: show.uuid,
    displayDate: show.displayDate,
    hasSoundboardSource: show.hasSoundboardSource,
    avgRating: show.avgRating,
    venueLabel: showVenueLabel(show),
    sourceCount: show.sourceCount,
    avgDurationLabel: show.humanizedAvgDuration(),
  };
}

/**
 * The show row itself, without its link: a show list wraps it in a
 * `ShowLink`, and search passes its own `onPress`. `byline` adds a line for
 * lists that mix artists; `children` adds lines below the venue.
 */
export const ShowRow = React.forwardRef<
  TouchableOpacityRef,
  SectionedListItemProps & {
    fields: ShowRowFields;
    popularity?: PopularitySnapshot | null;
    isTrendingSort?: boolean;
    playsWindow?: '1y' | '30d';
    venueLineCount?: number;
    byline?: string;
    children?: ReactNode;
  }
>(
  (
    {
      fields,
      popularity,
      isTrendingSort = false,
      playsWindow,
      venueLineCount = 2,
      byline,
      children,
      ...pressable
    },
    ref
  ) => {
    const hasOfflineTracks = useShowHasOfflineTracks(fields.uuid);
    const favorite = useFavorite('show', fields.uuid);

    return (
      <SectionedListItem ref={ref} {...pressable}>
        <Flex className="flex justify-between" full>
          <Flex className="flex-1 pr-2 grow" column>
            <Flex className="items-center flex-wrap" style={{ gap: 8 }}>
              <RowTitle>{fields.displayDate}</RowTitle>
              {fields.hasSoundboardSource && (
                <RelistenText className="text-xs font-bold text-relisten-blue-600">
                  SBD
                </RelistenText>
              )}
              {favorite.isFavorite && (
                <MaterialCommunityIcons name="cards-heart" color={colors.blue['200']} />
              )}
              {hasOfflineTracks && <SourceTrackSucceededIndicator />}
              <View className="grow">
                <Flex className="items-center justify-end">
                  <PopularityIndicator
                    popularity={popularity}
                    isTrendingSort={isTrendingSort}
                    playsWindow={playsWindow}
                  />
                  <SubtitleText>
                    {fields.avgRating != 0 &&
                      '\u00A0\u00A0' + fields.avgRating.toFixed(2) + '\u00A0★'}
                  </SubtitleText>
                </Flex>
              </View>
            </Flex>
            {byline ? <SubtitleText numberOfLines={1}>{byline}</SubtitleText> : null}
            <SubtitleRow className="flex-row">
              <SubtitleText numberOfLines={venueLineCount} className="flex-shrink">
                {fields.venueLabel}
              </SubtitleText>
              <SubtitleText className="text-right pl-2">
                <Plur word="tape" count={fields.sourceCount} />
                {fields.avgDurationLabel ? '\u00A0•\u00A0' + fields.avgDurationLabel : ''}
              </SubtitleText>
            </SubtitleRow>
            {children}
          </Flex>
        </Flex>
      </SectionedListItem>
    );
  }
);

ShowRow.displayName = 'ShowRow';

const ShowListItemView = ({
  show,
  children,
  isTrendingSort,
  preferOffline,
  venueLineCount,
  popularity,
  showArtist = false,
}: ShowListItemViewProps) => {
  return (
    <ShowLink
      show={{
        artist: show.artist,
        showUuid: show.uuid,
        preferOffline,
      }}
      asChild
    >
      <ShowRow
        fields={showRowFields(show)}
        popularity={popularity}
        isTrendingSort={isTrendingSort}
        venueLineCount={venueLineCount}
        byline={showArtist ? show.artist?.name : undefined}
      >
        {children}
      </ShowRow>
    </ShowLink>
  );
};

function useShowRowOptions() {
  const { fontScale } = useWindowDimensions();
  const { filters, sort } = useFilters<ShowFilterKey, Show>();
  const downloadedMode = React.useContext(DownloadedOnlyLinksContext);
  const active = (key: ShowFilterKey) => filters.some((f) => f.active && f.persistenceKey === key);
  let preferOffline: OfflinePreference | undefined;
  if (downloadedMode || active(ShowFilterKey.PlayableOffline)) {
    preferOffline = active(ShowFilterKey.Soundboard) ? 'sbd' : 'any';
  }
  return {
    preferOffline,
    venueLineCount: fontScale > 1.5 ? 3 : 2,
    isTrendingSort: active(ShowFilterKey.Trending),
    isNewestFirst:
      sort?.persistenceKey === ShowFilterKey.Date &&
      sort.sortDirection === SortDirection.Descending,
  };
}

export const ShowListItem = ({ show, children }: ShowListItemProps) => {
  const { isTrendingSort, venueLineCount, preferOffline } = useShowRowOptions();

  return (
    <ShowListItemView
      show={show}
      isTrendingSort={isTrendingSort}
      preferOffline={preferOffline}
      venueLineCount={venueLineCount}
      popularity={show.popularity?.snapshot()}
    >
      {children}
    </ShowListItemView>
  );
};

export enum ShowFilterKey {
  Library = 'library',
  Soundboard = 'soundboard',
  PlayableOffline = 'playableOffline',
  Date = 'date',
  Popular = 'popular',
  Trending = 'trending',
  Rating = 'rating',
  Tapes = 'tapes',
  Duration = 'duration',
  Search = 'search',
}

const showBrowse: BrowseOptions<ShowFilterKey> = {
  noun: 'show',
  searchPlaceholder: 'Search dates, venues, or cities',
  groups: [
    dateChoices(ShowFilterKey.Date),
    [
      descending(ShowFilterKey.Popular, 'Popular', icons.popular),
      descending(ShowFilterKey.Trending, 'Trending', icons.trending),
      descending(ShowFilterKey.Rating, 'Highest rated', icons.rating),
    ],
    [
      descending(ShowFilterKey.Tapes, 'Most tapes', icons.tapes),
      descending(ShowFilterKey.Duration, 'Longest', icons.duration),
    ],
  ],
};

const showDate = (show: Show) => show.displayDate;

type ShowPopularity = ReadonlyMap<string, PopularitySnapshot | null>;

function showPopularity(show: Show, byShow?: ShowPopularity) {
  return byShow ? byShow.get(show.uuid) : show.popularity;
}

export function useShowFilters(
  byShow?: ShowPopularity,
  initiallyOffline = false
): Filter<ShowFilterKey, Show>[] {
  const realm = useRealm();
  const downloadedMode = React.useContext(DownloadedOnlyLinksContext);
  const libraryShows = useLibraryShowCatalogUuids();
  const offlineShows = useOfflineCatalogUuids('show');
  const offlineSources = useOfflineCatalogUuids('source');

  return useMemo(() => {
    const filters: Filter<ShowFilterKey, Show>[] = [
      {
        persistenceKey: ShowFilterKey.Soundboard,
        title: 'SBD',
        active: false,
        filter: (show, active) => {
          // With Offline active, the soundboard itself must be on this device.
          if (!downloadedMode && !active.has(ShowFilterKey.PlayableOffline))
            return show.hasSoundboardSource;
          if (!offlineShows.has(show.uuid)) return false;
          return !!offlineSoundboard(
            realm.objects(Source).filtered('showUuid == $0', show.uuid),
            (uuid) => offlineSources.has(uuid),
            (uuid) => realm.objectForPrimaryKey(SourceRecording, uuid)?.type
          );
        },
      },
      {
        persistenceKey: ShowFilterKey.Library,
        title: 'My Library',
        active: false,
        filter: (show) => libraryShows.has(show.uuid),
        isGlobal: true,
      },
      {
        persistenceKey: ShowFilterKey.PlayableOffline,
        title: 'Offline',
        sessionOnly: true,
        active: initiallyOffline,
        filter: (show) => offlineShows.has(show.uuid),
      },
      {
        persistenceKey: ShowFilterKey.Date,
        title: 'Date',
        sortDirection: SortDirection.Ascending,
        active: true,
        sort: sortByScoreThenDate(showDate),
      },
      {
        persistenceKey: ShowFilterKey.Popular,
        title: 'Popular',
        sortDirection: SortDirection.Descending,
        active: false,
        sort: sortByScoreThenDate(showDate, (show) =>
          popularSortValue(showPopularity(show, byShow))
        ),
      },
      {
        persistenceKey: ShowFilterKey.Trending,
        title: 'Trending',
        sortDirection: SortDirection.Descending,
        active: false,
        sort: sortByScoreThenDate(
          showDate,
          (show) => showPopularity(show, byShow)?.momentumScore ?? 0
        ),
      },
      {
        persistenceKey: ShowFilterKey.Rating,
        title: 'Rating',
        sortDirection: SortDirection.Descending,
        active: false,
        sort: sortByScoreThenDate(showDate, (show) => show.avgRating),
      },
      {
        persistenceKey: ShowFilterKey.Tapes,
        title: 'Tapes',
        sortDirection: SortDirection.Descending,
        active: false,
        sort: sortByScoreThenDate(showDate, (show) => show.sourceCount),
      },
      {
        persistenceKey: ShowFilterKey.Duration,
        title: 'Duration',
        sortDirection: SortDirection.Descending,
        active: false,
        sort: sortByScoreThenDate(showDate, (show) => show.avgDuration ?? 0),
      },
      {
        persistenceKey: ShowFilterKey.Search,
        title: 'Search',
        active: false,
        searchFilter: (show, searchText) => {
          const search = searchText.toLowerCase();

          return (
            searchForSubstring(show.displayDate, search) ||
            searchForSubstring(showVenueName(show), search) ||
            searchForSubstring(show.artistVenue?.venue.name, search) ||
            searchForSubstring(show.venue?.name, search) ||
            searchForSubstring(showVenueLocation(show), search) ||
            searchForSubstring(show.venue?.pastNames, search) ||
            searchForSubstring(show.artist.name.toLowerCase(), search)
          );
        },
      },
    ];
    return downloadedMode
      ? filters.filter((f) => f.persistenceKey !== ShowFilterKey.PlayableOffline)
      : filters;
  }, [byShow, downloadedMode, initiallyOffline, libraryShows, offlineShows, offlineSources, realm]);
}

const DEFAULT_SHOW_FILTER = {
  persistenceKey: ShowFilterKey.Date,
  sortDirection: SortDirection.Ascending,
  active: true,
};

interface ShowListProps {
  initiallyOffline?: boolean;
  filterOptions?: FilteringOptions<ShowFilterKey>;
  ListHeaderComponent?: React.ReactElement;
  popularityByShow?: ShowPopularity;
  renderItem?: ListRenderItem<Show>;
  filters?: Filter<ShowFilterKey, Show>[];
  /** Names each row's artist, for lists that mix artists. */
  showArtist?: boolean;
  /**
   * The sections are years, oldest first. Sorts apply within a section, so a
   * descending date sort also needs the sections reversed to read newest first.
   */
  yearSections?: boolean;
}

export const ShowListContainer = (
  props: ShowListProps & Omit<FilterableListProps<Show>, 'renderItem'>
) => {
  const { initiallyOffline, ...listProps } = props;
  const filters = useShowFilters(props.popularityByShow, initiallyOffline);

  return (
    <FilteringProvider
      browse={showBrowse}
      filters={props.filters ?? filters}
      options={{ default: DEFAULT_SHOW_FILTER, ...(props.filterOptions || {}) }}
    >
      <ShowList {...listProps} />
    </FilteringProvider>
  );
};

export const ShowList = ({
  data,
  renderItem,
  popularityByShow,
  showArtist,
  yearSections,
  ...props
}: ShowListProps & Omit<FilterableListProps<Show>, 'renderItem'>) => {
  const { isTrendingSort, venueLineCount, preferOffline, isNewestFirst } = useShowRowOptions();
  const sections = useMemo(
    () => (yearSections && isNewestFirst ? [...data].reverse() : data),
    [data, isNewestFirst, yearSections]
  );

  const showListRenderItemDefault = useMemo<ListRenderItem<Show>>(() => {
    const renderShowListItem: ListRenderItem<Show> = (info) => (
      <ShowListItemView
        show={info.item}
        isTrendingSort={isTrendingSort}
        preferOffline={preferOffline}
        venueLineCount={venueLineCount}
        popularity={Popularity.snapshot(showPopularity(info.item, popularityByShow))}
        showArtist={showArtist}
      />
    );

    return renderShowListItem;
  }, [isTrendingSort, preferOffline, popularityByShow, venueLineCount, showArtist]);

  return (
    <FilterableList
      loadingLayout="show"
      data={sections}
      renderItem={renderItem || showListRenderItemDefault}
      {...props}
    />
  );
};
