import { useHeaderHeight } from 'expo-router/react-navigation';
import { FilterBarButton } from '@/relisten/components/filtering/filter_bar_buttons';
import { FilterMessage } from '@/relisten/components/filtering/filterable_list';
import { ControlledFilterBar } from '@/relisten/components/filtering/filter_bar';
import { SectionHeader } from '@/relisten/components/section_header';
import { SortDivider, SortMenu, type SortOption } from '@/relisten/components/filtering/sort_menu';
import { nativeMenuIcons } from '@/relisten/components/menus/native_menu_icons';
import { SourceRecording } from '@/relisten/realm/models/catalog';
import { useQuery } from '@/relisten/realm/schema';
import {
  tapeList,
  tapeTypes,
  type TapeFilter,
  type TapeSort,
} from '@/relisten/components/source/tape_list';
import { ItemSeparator } from '@/relisten/components/item_separator';
import { RefreshContextProvider, useRefreshContext } from '@/relisten/components/refresh_context';
import { RelistenText } from '@/relisten/components/relisten_text';
import { DisappearingHeaderScreen } from '@/relisten/components/screens/disappearing_title_screen';
import { Show } from '@/relisten/realm/models/show';
import { useFullShowWithSelectedSource } from '@/relisten/realm/models/show_repo';
import { Source } from '@/relisten/realm/models/source';
import { RelistenBlue } from '@/relisten/relisten_blue';
import { memo } from '@/relisten/util/memo';
import { useLocalSearchParams, useNavigation } from 'expo-router';
import { useEffect, useRef, useState, type FC } from 'react';
import { List as ListContentLoader } from 'react-content-loader/native';
import { Animated, ScrollView, ScrollViewProps, View } from 'react-native';
import Plur from '@/relisten/components/plur';
import { recordingProvider } from '@/relisten/components/source/recording_notes';
import { RelistenButton } from '@/relisten/components/relisten_button';
import {
  RecordingOverview,
  sourceActionHitSlop,
} from '@/relisten/components/source/source_components';
import { ShowLink, ShowRedirect } from '@/relisten/util/push_show';
import { Artist } from '@/relisten/realm/models/artist';
import {
  useFavoriteCatalogUuids,
  useOfflineCatalogUuids,
  useSourceHasOfflineTracks,
} from '@/relisten/realm/root_services';
import { usePlayerBottomScrollViewProps } from '@/relisten/player/ui/player_bar_layout';
import { useFavorite } from '@/relisten/library/favorite_hooks';

const tapeSortGroups: SortOption<TapeSort>[][] = [
  [{ title: 'Recommended', image: nativeMenuIcons.recommended }],
  [
    { title: 'Rating', image: nativeMenuIcons.rating },
    { title: 'Most reviews', image: nativeMenuIcons.reviews },
  ],
  [
    { title: 'Recently updated', image: nativeMenuIcons.updated },
    { title: 'Longest', image: nativeMenuIcons.duration },
  ],
];

export default function Page() {
  const navigation = useNavigation();
  const { showUuid, sourceUuid } = useLocalSearchParams<{
    showUuid: string;
    sourceUuid?: string;
  }>();

  const { results, show, artist, sources, selectedSource } = useFullShowWithSelectedSource(
    showUuid,
    sourceUuid ?? 'initial'
  );

  useEffect(() => {
    navigation.setOptions({
      title: show?.displayDate,
    });
  }, [show]);

  if (sources.length === 1) {
    return (
      <ShowRedirect
        show={{
          artist: artist!,
          showUuid: show.uuid,
          sourceUuid: sources[0].uuid,
        }}
      />
    );
  }

  return (
    <RefreshContextProvider
      networkBackedResults={results}
      extraRefreshingConsideration={() => !selectedSource}
    >
      <DisappearingHeaderScreen
        key={showUuid}
        ScrollableComponent={SourcesList}
        show={show}
        sources={sources}
        selectedUuid={sourceUuid}
        artist={artist!}
      />
    </RefreshContextProvider>
  );
}

const SourcesList = ({
  show,
  sources,
  selectedUuid,
  artist,
  ...props
}: {
  show: Show | undefined;
  artist: Artist;
  sources: Source[];
  selectedUuid?: string;
} & ScrollViewProps) => {
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const headerHeight = useHeaderHeight();
  const [search, setSearch] = useState<string>();
  const [sort, setSort] = useState<TapeSort>('Recommended');
  const [filter, setFilter] = useState<TapeFilter>('All');
  const [offlineOnly, setOfflineOnly] = useState(false);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const offline = useOfflineCatalogUuids('source');
  const favorites = useFavoriteCatalogUuids('source');
  const recordings = useQuery(
    SourceRecording,
    (rows) =>
      rows.filtered(
        'sourceUuid IN $0',
        sources.map((s) => s.uuid)
      ),
    [sources]
  );
  const { visible, chips, active, showSort } = tapeList(sources, recordings, sort, filter, {
    search,
    offline: offlineOnly ? offline : undefined,
    favorites: favoritesOnly ? favorites : undefined,
  });
  const showOffline = offlineOnly || sources.some((s) => offline.has(s.uuid));
  const showFavorites = favoritesOnly || sources.some((s) => favorites.has(s.uuid));
  function clearFilters() {
    setSearch('');
    setFilter('All');
    setOfflineOnly(false);
    setFavoritesOnly(false);
  }
  // A sticky control can be changed from the end of a long list.
  useEffect(() => {
    scroll.current?.scrollTo({ y: -headerHeight, animated: false });
  }, [sort, filter, search, offlineOnly, favoritesOnly, headerHeight]);
  const { refreshing } = useRefreshContext();
  const playerBottomScrollViewProps = usePlayerBottomScrollViewProps({
    contentInsetAdjustmentBehavior: props.contentInsetAdjustmentBehavior,
    contentContainerStyle: props.contentContainerStyle,
    scrollIndicatorInsets: props.scrollIndicatorInsets,
  });

  if (refreshing || !show) {
    return (
      <View className="w-full p-4">
        <ListContentLoader
          backgroundColor={RelistenBlue[800]}
          foregroundColor={RelistenBlue[700]}
        />
      </View>
    );
  }

  return (
    <Animated.ScrollView
      ref={scroll}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      stickyHeaderIndices={showSort ? [1] : undefined}
      style={{ flex: 1 }}
      {...props}
      {...playerBottomScrollViewProps}
    >
      <View className="w-full">
        <RelistenText className="w-full py-2 text-center text-4xl font-bold text-white">
          {show.displayDate}
        </RelistenText>
        <View
          className="flex-row flex-wrap items-center justify-center px-4 pb-2"
          style={{ columnGap: 16 }}
        >
          <RelistenText className="italic text-gray-300">{artist.name}</RelistenText>
          {!chips.length && (
            <RelistenText className="text-sm font-semibold">
              <Plur word="tape" count={sources.length} />
            </RelistenText>
          )}
        </View>
      </View>
      {showSort ? (
        <SectionHeader className="p-0">
          <ControlledFilterBar<TapeFilter | 'search'>
            pinSearch
            searchPlaceholder={`Search ${active === 'FM' ? 'FM' : tapeTypes[active].toLowerCase()} tapes`}
            filters={[
              { persistenceKey: 'search', title: 'Search', active: false, hasSearchFilter: true },
              ...chips.map(({ key, label }) => ({
                persistenceKey: key,
                title: label,
                active: key === active,
              })),
            ]}
            onFilterButtonPress={({ persistenceKey }) => {
              if (persistenceKey !== 'search') setFilter(persistenceKey);
            }}
            searchText={search}
            onSearchTextChanged={setSearch}
          >
            <SortMenu
              groups={tapeSortGroups}
              value={sort}
              onChange={(choice) => setSort(choice.title)}
            />
            {(chips.length > 0 || showOffline || showFavorites) && <SortDivider />}
            {showOffline && (
              <FilterBarButton
                filter={{ persistenceKey: 'offline', title: 'Offline', active: offlineOnly }}
                hitSlop={{ top: 9, bottom: 9 }}
                onPress={() => setOfflineOnly((active) => !active)}
              />
            )}
            {showFavorites && (
              <FilterBarButton
                filter={{ persistenceKey: 'favorites', title: 'Favorites', active: favoritesOnly }}
                hitSlop={{ top: 9, bottom: 9 }}
                onPress={() => setFavoritesOnly((active) => !active)}
              />
            )}
            {(showOffline || showFavorites) && chips.length > 0 && <SortDivider />}
          </ControlledFilterBar>
        </SectionHeader>
      ) : (
        <ItemSeparator />
      )}
      {!visible.length && <FilterMessage noun="tape" onClear={clearFilters} />}
      {visible.map((source) => (
        <SourceDetail
          key={source.uuid}
          source={source}
          show={show}
          artist={artist}
          selected={source.uuid === selectedUuid}
        />
      ))}
    </Animated.ScrollView>
  );
};

export const SourceDetail: FC<{
  source: Source;
  show: Show;
  selected: boolean;
  artist: Artist;
}> = memo(({ show, source, artist, selected }) => {
  const hasOfflineTracks = useSourceHasOfflineTracks(source.uuid);
  const favorite = useFavorite('source', source.uuid);
  const { identifier, name } = recordingProvider(source.links(), source.upstreamIdentifier);
  const tapeLabel = [
    selected ? 'Selected tape, open tracklist' : 'Select tape',
    source.taper,
    source.humanizedDuration(),
    identifier || name,
  ]
    .filter(Boolean)
    .join(', ');
  return (
    <View>
      <View
        className={
          selected
            ? 'border-l-2 border-relisten-blue-200 bg-relisten-blue-800/40 pl-3.5 pr-4'
            : 'px-4'
        }
      >
        <RecordingOverview
          source={source}
          selected={selected}
          favorite={favorite.isFavorite}
          downloaded={hasOfflineTracks}
        />
        <ShowLink show={{ artist, showUuid: show.uuid, sourceUuid: source.uuid }} asChild>
          <RelistenButton
            className="mt-[3px] mb-4 min-h-[38px]"
            hitSlop={sourceActionHitSlop}
            intent={selected ? 'outline' : 'none'}
            accessibilityRole="link"
            accessibilityState={{ selected }}
            accessibilityLabel={tapeLabel}
          >
            {selected ? '\u2713 Selected' : 'Select tape'}
          </RelistenButton>
        </ShowLink>
      </View>
      <ItemSeparator />
    </View>
  );
});
