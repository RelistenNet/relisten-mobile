import { Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, View } from 'react-native';
import { useAccountsApiClient } from '@/relisten/accounts/account_context';
import { ItemSeparator } from '@/relisten/components/item_separator';
import { RelistenButton } from '@/relisten/components/relisten_button';
import { RelistenText } from '@/relisten/components/relisten_text';
import { usePlayerBottomScrollViewProps } from '@/relisten/player/ui/player_bar_layout';
import {
  PublicPlaylistRow,
  publicPlaylistsPath,
  type PublicPlaylistCard,
  type PublicPlaylistPage,
  type PublicPlaylistSort,
} from '@/relisten/playlists/public_playlists';
import { useShouldMakeNetworkRequests } from '@/relisten/util/netinfo';

const sorts: Record<PublicPlaylistSort, string> = {
  recent: 'Recent',
  followers: 'Most followed',
  plays: 'Most played',
};

export default function DiscoverPlaylistsPage() {
  const api = useAccountsApiClient();
  const online = useShouldMakeNetworkRequests();
  const [request, setRequest] = useState<{ sort: PublicPlaylistSort; cursor?: string }>({
    sort: 'recent',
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

  // The chips live in the list header so the list's automatic inset keeps
  // them below the navigation bar, like the other playlist screens.
  const sortChips = (
    <View className="flex-row flex-wrap gap-2 p-3">
      {(Object.keys(sorts) as PublicPlaylistSort[]).map((sort) => {
        const selected = sort === request.sort;

        return (
          <RelistenButton
            key={sort}
            intent={selected ? 'primary' : 'none'}
            accessibilityState={{ selected }}
            onPress={() => {
              if (!selected) {
                setRequest({ sort });
              }
            }}
          >
            {sorts[sort]}
          </RelistenButton>
        );
      })}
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
        renderItem={({ item }) => <PublicPlaylistRow playlist={item} />}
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
