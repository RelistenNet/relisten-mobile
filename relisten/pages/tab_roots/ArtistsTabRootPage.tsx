import { useRelistenApi } from '@/relisten/api/context';
import { catalogShowTarget } from '@/relisten/util/show_route';
import {
  ARTIST_SORT_FILTERS,
  artistBrowse,
  ArtistSortKey,
} from '@/relisten/components/artist_filters';
import {
  type ArtistListEntry,
  ArtistListItem,
  useArtistList,
} from '@/relisten/components/artist_rows';
import { FilterBar } from '@/relisten/components/filtering/filter_bar';
import {
  FilteringOptions,
  FilteringProvider,
  SortDirection,
  useFilters,
} from '@/relisten/components/filtering/filters';
import { RefreshContextProvider } from '@/relisten/components/refresh_context';
import { RelistenButton } from '@/relisten/components/relisten_button';
import {
  RelistenSectionData,
  RelistenSectionList,
} from '@/relisten/components/relisten_section_list';
import { RelistenText } from '@/relisten/components/relisten_text';
import { RowWithAction } from '@/relisten/components/row_with_action';
import { ScrollScreen } from '@/relisten/components/screens/ScrollScreen';
import { SectionHeader } from '@/relisten/components/section_header';
import { ArtistShowTrays } from '@/relisten/pages/artist/artist_show_trays';
import { LegacyDataMigrationModal } from '@/relisten/pages/legacy_migration';
import { selectFeaturedArtists } from '@/relisten/pages/tab_roots/featured_artists';
import { Artist } from '@/relisten/realm/models/artist';
import { useArtists } from '@/relisten/realm/models/artist_repo';
import { useTopPlayedArtistUuidsOnce } from '@/relisten/realm/models/history/playback_history_entry_repo';
import {
  useFavoriteCatalogUuids,
  useRemainingDownloadsCount,
} from '@/relisten/realm/root_services';
import { logTabRootDebug } from '@/relisten/util/profile_logging';
import { usePushShowRespectingUserSettings } from '@/relisten/util/push_show';
import { useGroupSegment } from '@/relisten/util/routes';
import { Link, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useReducer, type ReactElement } from 'react';
import { TouchableOpacity, View } from 'react-native';
import Realm from 'realm';
import { sample } from 'remeda';

const FavoritesSectionHeader = ({ favorites }: { favorites: Artist[] }) => {
  const { apiClient } = useRelistenApi();
  const { pushShow } = usePushShowRespectingUserSettings();

  if (favorites.length === 0) {
    return <SectionHeader title="Favorites" />;
  }

  const playRandomShow = async () => {
    const randomFavorite = sample([...favorites], 1)[0]!;
    const randomShow = await apiClient.randomShow(randomFavorite.uuid);

    if (randomShow.data) {
      pushShow({
        artist: randomFavorite,
        ...catalogShowTarget(randomShow.data),
        overrideGroupSegment: '(artists)',
      });
    }
  };

  return (
    <View>
      <View className="flex flex-row items-center justify-between px-4">
        <RelistenText className="text-m font-bold">Favorites</RelistenText>
        <RelistenButton className="m-2" asyncOnPress={playRandomShow} automaticLoadingIndicator>
          Random Show
        </RelistenButton>
      </View>
      <ArtistShowTrays artists={favorites} />
    </View>
  );
};

type ArtistsListProps = {
  artists: Realm.Results<Artist>;
  favoriteCollections: ReturnType<typeof useArtistList>['favoriteCollections'];
  collectionRows: ReturnType<typeof useArtistList>['collectionRows'];
};

const FEATURED_ARTISTS_FILTER_OPTIONS: FilteringOptions<ArtistSortKey> = {
  // v2 -> reset to Popular so that the long list of artists don't get overridden confusing alphabetical
  persistence: { key: 'artists/featured-v2' },
  default: {
    persistenceKey: ArtistSortKey.Popular,
    sortDirection: SortDirection.Descending,
    active: true,
  },
};

const FeaturedSectionHeader = () => {
  const router = useRouter();
  const groupSegment = useGroupSegment();

  const allArtistsRoute = `/relisten/tabs/${groupSegment}/all`;

  return (
    <View>
      <View className="bg-relisten-blue-800 px-4 py-2">
        <RowWithAction title="Featured Artists" subtitle="Top artists right now">
          <RelistenButton intent="outline" size="thin" onPress={() => router.push(allArtistsRoute)}>
            View All
          </RelistenButton>
        </RowWithAction>
      </View>
      <View className="bg-relisten-blue-800">
        <FilterBar
          openSearch={() => router.push({ pathname: allArtistsRoute, params: { search: '1' } })}
        />
      </View>
    </View>
  );
};

const FavoritesEmptyState = ({ onViewAll }: { onViewAll: () => void }) => {
  return (
    <View className="px-4 py-6">
      <RelistenText className="text-xl font-bold">Follow the music</RelistenText>
      <RelistenText className="pt-2 text-gray-400">
        Tap the heart to save artists and collections here. Favorite artists also give you On This
        Day picks.
      </RelistenText>
      <View className="pt-4">
        <RelistenButton onPress={onViewAll}>Browse all artists</RelistenButton>
      </View>
    </View>
  );
};

const OnlineArtistsListContent = ({
  artists,
  collectionRows,
  favoriteCollections,
}: ArtistsListProps) => {
  const router = useRouter();
  const groupSegment = useGroupSegment();
  const { filter } = useFilters<ArtistSortKey, ArtistListEntry>();
  const favoriteArtistUuids = useFavoriteCatalogUuids('artist');
  const [focusRevision, refreshAfterFocus] = useReducer((revision: number) => revision + 1, 0);

  useFocusEffect(
    useCallback(() => {
      // This stack freezes its root while artist details are visible. Refreshing
      // on focus makes it re-read external-store changes received while frozen.
      refreshAfterFocus();
    }, [])
  );

  const allArtistsRoute = `/relisten/tabs/${groupSegment}/all`;

  const { all, favorites, featured } = useMemo(() => {
    const allSorted = [...artists].sort((a, b) => a.sortName.localeCompare(b.sortName));
    const favoritesSorted = allSorted.filter((artist) => favoriteArtistUuids.has(artist.uuid));
    const featuredArtists = selectFeaturedArtists(allSorted, (artist) =>
      favoriteArtistUuids.has(artist.uuid)
    );

    return {
      all: allSorted,
      favorites: favoritesSorted,
      featured: filter([...collectionRows, ...featuredArtists]),
    };
  }, [artists, collectionRows, favoriteArtistUuids, filter, focusRevision]);

  const shouldSuggestFavorites = favorites.length < 3;
  const topPlayedArtistUuids = useTopPlayedArtistUuidsOnce(6, shouldSuggestFavorites);

  const suggestedFavorites = useMemo(() => {
    if (!shouldSuggestFavorites || topPlayedArtistUuids.length === 0) {
      return [];
    }

    const favoriteUuids = new Set(favorites.map((artist) => artist.uuid));
    const artistByUuid = new Map(all.map((artist) => [artist.uuid, artist]));
    const needed = Math.max(0, 3 - favorites.length);

    return topPlayedArtistUuids
      .map((uuid) => artistByUuid.get(uuid))
      .filter((artist): artist is Artist => !!artist && !favoriteUuids.has(artist.uuid))
      .slice(0, needed);
  }, [all, favorites, shouldSuggestFavorites, topPlayedArtistUuids]);

  const listExtraData = useMemo(
    () => ({ favoriteArtistUuids, focusRevision }),
    [favoriteArtistUuids, focusRevision]
  );

  const hasFavorites =
    favorites.length + favoriteCollections.length + suggestedFavorites.length > 0;
  const sectionedArtists = useMemo<RelistenSectionData<ArtistListEntry>>(() => {
    const sections: {
      sectionTitle?: string;
      data: ReadonlyArray<ArtistListEntry>;
      headerComponent?: ReactElement;
    }[] = [];

    const saved = [...favorites, ...favoriteCollections].sort((a, b) =>
      a.sortName.localeCompare(b.sortName)
    );
    if (hasFavorites) {
      sections.push({
        sectionTitle: 'Favorites',
        headerComponent: (
          <FavoritesSectionHeader favorites={[...favorites, ...suggestedFavorites]} />
        ),
        data: [...saved, ...suggestedFavorites],
      });
    }

    if (featured.length > 0) {
      sections.push({
        sectionTitle: 'Featured',
        headerComponent: <FeaturedSectionHeader />,
        data: featured,
      });
    }

    return sections;
  }, [hasFavorites, favorites, favoriteCollections, suggestedFavorites, featured]);

  return (
    <RelistenSectionList
      data={sectionedArtists}
      extraData={listExtraData}
      renderItem={({ item }) => {
        return <ArtistListItem item={item} />;
      }}
      renderSectionHeader={({ headerComponent, sectionTitle }) => {
        if (headerComponent) {
          return <View>{headerComponent}</View>;
        }

        return <SectionHeader title={sectionTitle} />;
      }}
      ListHeaderComponent={
        !hasFavorites ? (
          <FavoritesEmptyState onViewAll={() => router.push(allArtistsRoute)} />
        ) : undefined
      }
      pullToRefresh
    />
  );
};

const ArtistsList = (props: ArtistsListProps) => {
  return (
    <FilteringProvider
      browse={artistBrowse}
      filters={ARTIST_SORT_FILTERS}
      options={FEATURED_ARTISTS_FILTER_OPTIONS}
    >
      <OnlineArtistsListContent {...props} />
    </FilteringProvider>
  );
};

function ArtistsRootPage() {
  const results = useArtistList(useArtists(), 'featured');
  const groupSegment = useGroupSegment();
  const { data: artists } = results;
  const downloadsCount = useRemainingDownloadsCount();

  return (
    <ScrollScreen>
      <RefreshContextProvider networkBackedResults={results}>
        {downloadsCount > 0 && (
          <TouchableOpacity>
            <Link
              href={{
                pathname: `/relisten/tabs/${groupSegment}/downloading`,
              }}
              className="bg-relisten-blue-700 px-4 py-4 text-center"
            >
              <RelistenText>{downloadsCount} tracks downloading&nbsp;›</RelistenText>
            </Link>
          </TouchableOpacity>
        )}

        <ArtistsList
          artists={artists}
          collectionRows={results.collectionRows}
          favoriteCollections={results.favoriteCollections}
        />
      </RefreshContextProvider>
      <LegacyDataMigrationModal />
    </ScrollScreen>
  );
}

export default function ArtistsTabRootPage() {
  const groupSegment = useGroupSegment();

  useEffect(() => {
    logTabRootDebug(`mount group=${groupSegment ?? '<unknown>'}`);

    return () => {
      logTabRootDebug(`unmount group=${groupSegment ?? '<unknown>'}`);
    };
  }, [groupSegment]);

  useFocusEffect(
    useCallback(() => {
      logTabRootDebug(`focus group=${groupSegment ?? '<unknown>'}`);

      return () => {
        logTabRootDebug(`blur group=${groupSegment ?? '<unknown>'}`);
      };
    }, [groupSegment])
  );

  return <ArtistsRootPage />;
}
