import { ListLoadingIndicator } from '@/relisten/components/list_loading_indicator';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { FilterChip } from '@/relisten/components/filtering/filter_chip';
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
import {
  RefreshContextProvider,
  useRefreshContext,
  LoadNotice,
} from '@/relisten/components/refresh_context';
import { RelistenText } from '@/relisten/components/relisten_text';
import { DisappearingHeaderScreen } from '@/relisten/components/screens/disappearing_title_screen';
import { Show } from '@/relisten/realm/models/show';
import { useFullShowWithSelectedSource } from '@/relisten/realm/models/show_repo';
import { Source } from '@/relisten/realm/models/source';
import { memo } from '@/relisten/util/memo';
import { useLocalSearchParams, useNavigation } from 'expo-router';
import { useEffect, useRef, useState, type FC } from 'react';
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

  const { results, show, artist, sources } = useFullShowWithSelectedSource(
    showUuid,
    sourceUuid ?? 'initial'
  );

  useEffect(() => {
    navigation.setOptions({
      title: show?.displayDate,
    });
  }, [show]);

  if (!results.isNetworkLoading && sources.length === 1) {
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
    <RefreshContextProvider networkBackedResults={results}>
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
  const downloaded = useOfflineCatalogUuids('source');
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
  const { loading, failed, offline, showCached } = useRefreshContext();
  // Keep search and sort in place while the show summary is all we have.
  const tapeCount = loading && show ? show.sourceCount : sources.length;
  const { visible, chips, active, showSort } = tapeList(sources, recordings, sort, filter, {
    tapeCount,
    search,
    offline: offlineOnly ? downloaded : undefined,
    favorites: favoritesOnly ? favorites : undefined,
  });
  const showOffline = offlineOnly || sources.some((s) => downloaded.has(s.uuid));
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
  const playerBottomScrollViewProps = usePlayerBottomScrollViewProps({
    contentInsetAdjustmentBehavior: props.contentInsetAdjustmentBehavior,
    contentContainerStyle: props.contentContainerStyle,
    scrollIndicatorInsets: props.scrollIndicatorInsets,
  });

  const placeholder = (
    <ListLoadingIndicator
      layout="recording"
      onShowCached={sources.length ? showCached : undefined}
    />
  );
  if (!show || !artist) return loading ? placeholder : <LoadNotice />;
  if (!loading && !sources.length) {
    if (failed || offline) return <LoadNotice />;
    return <RelistenText className="p-4 text-center">No recordings available.</RelistenText>;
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
        {failed && <LoadNotice hasRows />}
        <RelistenText className="w-full py-2 text-center text-4xl font-bold text-white">
          {show.displayDate}
        </RelistenText>
        <View
          className="flex-row flex-wrap items-center justify-center px-4 pb-2"
          style={{ columnGap: 16 }}
        >
          <RelistenText className="italic text-gray-300">{artist.name}</RelistenText>
          {!chips.length && !(loading && showSort) && (
            <RelistenText className="text-sm font-semibold">
              <Plur word="tape" count={tapeCount} />
            </RelistenText>
          )}
        </View>
      </View>
      {showSort ? (
        <SectionHeader className="p-0">
          <ControlledFilterBar
            searchPlaceholder={`Search ${active === 'FM' ? 'FM' : tapeTypes[active].toLowerCase()} tapes`}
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
              <FilterChip selected={offlineOnly} onPress={() => setOfflineOnly(!offlineOnly)}>
                Offline
              </FilterChip>
            )}
            {showFavorites && (
              <FilterChip selected={favoritesOnly} onPress={() => setFavoritesOnly(!favoritesOnly)}>
                Favorites
              </FilterChip>
            )}
            {(showOffline || showFavorites) && chips.length > 0 && <SortDivider />}
            {chips.map(({ key, label }) => (
              <FilterChip key={key} selected={key === active} onPress={() => setFilter(key)}>
                {label}
              </FilterChip>
            ))}
          </ControlledFilterBar>
        </SectionHeader>
      ) : (
        <ItemSeparator />
      )}
      {loading ? (
        placeholder
      ) : !visible.length ? (
        <FilterMessage noun="tape" onClear={clearFilters} />
      ) : (
        visible.map((source) => (
          <SourceDetail
            key={source.uuid}
            source={source}
            show={show}
            artist={artist}
            selected={source.uuid === selectedUuid}
          />
        ))
      )}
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
