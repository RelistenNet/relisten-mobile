import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, ScrollView, View } from 'react-native';
import { NonSearchFilterBar } from '@/relisten/components/filtering/filter_bar';
import { SortDirection, type FilterControl } from '@/relisten/components/filtering/filters';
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

const sorts: Record<PublicPlaylistSort, string> = {
  recent: 'Updated',
  followers: 'Followers',
  plays: 'Popular',
};

function isPublicPlaylistSort(value: unknown): value is PublicPlaylistSort {
  return typeof value === 'string' && value in sorts;
}

/** Public playlists, opened on the `sort` route parameter when a link sets one. */
export default function DiscoverPlaylistsPage() {
  const api = useAccountsApiClient();
  const online = useShouldMakeNetworkRequests();
  const { sort: initialSort } = useLocalSearchParams<{ sort?: string }>();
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
        publicPlaylistsPath(request.sort, { cursor: request.cursor }),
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
  }, [api, online, request]);

  const current = page?.sort === request.sort ? page : undefined;
  const artistNames = useArtistNames(current?.rows ?? EMPTY_ROWS);

  // The same chip bar as every show list. Sorting runs on the server, so the
  // chips only report the choice; the list refetches in that order.
  const sortControls: FilterControl<PublicPlaylistSort>[] = (
    Object.keys(sorts) as PublicPlaylistSort[]
  ).map((sort) => ({
    persistenceKey: sort,
    title: sorts[sort],
    active: sort === request.sort,
    isNumeric: true,
    sortDirection: SortDirection.Descending,
  }));
  // In the list header so the list's automatic inset keeps them below the
  // navigation bar, like the other playlist screens.
  const sortChips = (
    <View className="bg-relisten-blue-800">
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <NonSearchFilterBar
          filters={sortControls}
          onFilterButtonPress={(control) => {
            if (control.persistenceKey !== request.sort) {
              setRequest({ sort: control.persistenceKey });
            }
          }}
          enterSearch={() => {}}
        />
      </ScrollView>
    </View>
  );

  return (
    <View className="flex-1 bg-relisten-blue-900">
      <Stack.Screen options={{ title: 'Discover Playlists' }} />
      <FlatList
        data={online ? (current?.rows ?? []) : []}
        keyExtractor={(card) => card.playlist_id}
        ItemSeparatorComponent={ItemSeparator}
        ListHeaderComponent={sortChips}
        renderItem={({ item }) => <PublicPlaylistRow playlist={item} artistNames={artistNames} />}
        ListEmptyComponent={
          !online ? (
            <RelistenText className="p-4">
              Connect to the internet to browse playlists.
            </RelistenText>
          ) : !loading && !error ? (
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
