import { encodeUuidCatalogId } from '@/relisten/api/catalog/identity';
import { useLocalPlaylistIds } from '@/relisten/playlists/playlist_hooks';
import { ListLoadingIndicator } from '@/relisten/components/list_loading_indicator';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, View } from 'react-native';
import { SortMenu } from '@/relisten/components/filtering/sort_menu';
import { nativeMenuIcons as icons } from '@/relisten/components/menus/native_menu_icons';
import { useAccountsApiClient } from '@/relisten/accounts/account_context';
import { ItemSeparator } from '@/relisten/components/item_separator';
import { RelistenButton } from '@/relisten/components/relisten_button';
import { RelistenText } from '@/relisten/components/relisten_text';
import { usePlayerBottomScrollViewProps } from '@/relisten/player/ui/player_bar_layout';
import {
  PublicPlaylistRow,
  useArtistNames,
  publicPlaylistsPath,
  type PublicPlaylistCard,
  type PublicPlaylistPage,
  type PublicPlaylistSort,
} from '@/relisten/playlists/public_playlists';
import { useShouldMakeNetworkRequests } from '@/relisten/util/netinfo';

const EMPTY_ROWS: PublicPlaylistCard[] = [];

const sorts = [
  { key: 'recent', title: 'Recently updated', image: icons.updated },
  { key: 'followers', title: 'Most followers', image: icons.group },
  { key: 'plays', title: 'Popular', image: icons.popular },
] as const;

function isPublicPlaylistSort(value: unknown): value is PublicPlaylistSort {
  return sorts.some(({ key }) => key === value);
}

/** Public playlists, opened on the `sort` route parameter when a link sets one. */
export default function DiscoverPlaylistsPage() {
  const api = useAccountsApiClient();
  const online = useShouldMakeNetworkRequests();
  const {
    sort: initialSort,
    artistUuid,
    artistName,
  } = useLocalSearchParams<{ sort?: string; artistUuid?: string; artistName?: string }>();
  const [request, setRequest] = useState<{ sort: PublicPlaylistSort; cursor?: string }>({
    sort: isPublicPlaylistSort(initialSort) ? initialSort : 'recent',
  });
  const [page, setPage] = useState<{
    sort: PublicPlaylistSort;
    rows: PublicPlaylistCard[];
    next: string | null;
  }>();
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const scrollProps = usePlayerBottomScrollViewProps({});

  useEffect(() => {
    if (!online) return;
    const controller = new AbortController();
    setError(false);
    setLoading(true);
    void api
      .requestAnonymously<PublicPlaylistPage>(
        publicPlaylistsPath(request.sort, {
          cursor: request.cursor,
          artist: artistUuid ? encodeUuidCatalogId(artistUuid, 'artist') : undefined,
        }),
        {
          signal: controller.signal,
        }
      )
      .then(
        (received) => {
          if (controller.signal.aborted) return;
          setPage((current) => ({
            sort: request.sort,
            rows:
              request.cursor && current?.sort === request.sort
                ? [
                    ...new Map(
                      [...current.rows, ...received.playlists].map((row) => [row.playlist_id, row])
                    ).values(),
                  ]
                : received.playlists,
            next: received.next_cursor,
          }));
          setLoading(false);
        },
        () => {
          if (!controller.signal.aborted) {
            setError(true);
            setLoading(false);
          }
        }
      );
    return () => {
      controller.abort();
    };
  }, [api, artistUuid, online, request]);

  const current = page?.sort === request.sort ? page : undefined;
  const localIds = useLocalPlaylistIds();
  const artistNames = useArtistNames(current?.rows ?? EMPTY_ROWS);

  // The server owns this order. Changing it starts a new page sequence.
  const sortMenu = (
    <View className="min-h-[56px] flex-row items-center bg-relisten-blue-800 px-4">
      <SortMenu
        groups={[sorts]}
        value={sorts.find(({ key }) => key === request.sort)!.title}
        onChange={({ key }) => {
          if (key !== request.sort) setRequest({ sort: key });
        }}
      />
    </View>
  );

  return (
    <View className="flex-1 bg-relisten-blue-900">
      <Stack.Screen
        options={{ title: artistName ? `${artistName} Playlists` : 'Discover Playlists' }}
      />
      <FlatList
        data={online ? (current?.rows ?? []) : []}
        keyExtractor={(card) => card.playlist_id}
        ItemSeparatorComponent={ItemSeparator}
        ListHeaderComponent={sortMenu}
        renderItem={({ item }) => (
          <PublicPlaylistRow localIds={localIds} playlist={item} artistNames={artistNames} />
        )}
        ListEmptyComponent={
          !online ? (
            <RelistenText className="p-4">
              Connect to the internet to browse playlists.
            </RelistenText>
          ) : loading ? (
            <ListLoadingIndicator />
          ) : !error ? (
            <RelistenText className="p-4">No public playlists yet.</RelistenText>
          ) : undefined
        }
        ListFooterComponent={
          !online ? undefined : error ? (
            <RelistenButton onPress={() => setRequest({ ...request })}>Try Again</RelistenButton>
          ) : current?.next ? (
            <RelistenButton
              disabled={loading}
              onPress={() => setRequest({ sort: request.sort, cursor: current.next! })}
            >
              Load More
            </RelistenButton>
          ) : undefined
        }
        {...scrollProps}
      />
    </View>
  );
}
