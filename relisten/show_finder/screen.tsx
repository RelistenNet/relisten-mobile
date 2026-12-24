import { useEffect, useState, useMemo } from 'react';
import { ActivityIndicator, FlatList, View } from 'react-native';
import { useShouldMakeNetworkRequests } from '@/relisten/util/netinfo';
import { RelistenText as Text } from '@/relisten/components/relisten_text';
import { RelistenButton } from '@/relisten/components/relisten_button';
import { Toolbar } from './toolbar';

import { usePlayerBottomScrollViewProps } from '@/relisten/player/ui/player_bar_layout';
import type { Artist } from '@/relisten/realm/models/artist';
import { useSongs } from '@/relisten/realm/models/song_repo';
import { NormalizedSong } from '@/relisten/realm/models/catalog';
import { retainShortCatalogId } from '@/relisten/api/catalog/identity';
import type { FinderQuery } from '@/relisten/api/catalog/show_finder';

import { ShowResult } from './result';
import { useResults } from './use_results';
import type { SearchFailure } from './pages';

export function FinderScreen({ artist }: { artist: Artist }) {
  const [query, setQuery] = useState<FinderQuery>({});
  const [names, setNames] = useState<Record<string, string>>({});
  const songs = useSongs(artist.uuid);
  const options = useMemo(
    () =>
      songs.data
        .flatMap(({ record, name, showCount }) =>
          record instanceof NormalizedSong
            ? [
                {
                  id: retainShortCatalogId(record.id, 'song'),
                  name,
                  keywords: record.aliases.join(' '),
                  detail: showCount + ' shows',
                  count: showCount,
                },
              ]
            : []
        )
        .sort((a, b) => b.count - a.count),
    [songs.data]
  );
  const labels = { ...names, ...Object.fromEntries(options.map((o) => [o.id, o.name])) };
  const online = useShouldMakeNetworkRequests();
  const { rows, total, cursor, error, loading, load, years } = useResults(
    artist.uuid,
    query,
    online
  );
  const padding = usePlayerBottomScrollViewProps();
  return (
    <View className="flex-1 bg-relisten-blue-900">
      <Toolbar
        artist={artist}
        query={query}
        bins={years}
        labels={labels}
        songs={options}
        loading={songs.isNetworkLoading}
        apply={(q, extra) => {
          if (extra) setNames({ ...names, ...extra });
          setQuery(q);
        }}
      />
      <View className="flex-row items-center justify-between px-4 py-3">
        <Text className="font-bold text-relisten-blue-200">
          {total === undefined
            ? artist.name
            : total.toLocaleString() + ' ' + artist.name + (total === 1 ? ' show' : ' shows')}
        </Text>
        {!online && <Text>Offline</Text>}
      </View>
      <FlatList
        key={JSON.stringify(query)}
        {...padding}
        data={rows}
        keyExtractor={(row) => row.fields.uuid}
        renderItem={({ item }) => <ShowResult row={item} artist={artist} />}
        onEndReachedThreshold={0.6}
        onEndReached={() => {
          if (cursor && !error && !loading) void load();
        }}
        ListEmptyComponent={
          total === 0 ? (
            <Text className="p-6 text-center">No matches. Try a wider range or fewer songs.</Text>
          ) : undefined
        }
        ListFooterComponent={
          loading ? (
            <ActivityIndicator color="white" className="my-6" />
          ) : error && online ? (
            <Retry error={error} retry={load} />
          ) : undefined
        }
      />
    </View>
  );
}

function Retry({ error, retry }: { error: SearchFailure; retry: () => void }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setReady(true), Math.max(0, (error.retryAt ?? 0) - Date.now()));
    return () => clearTimeout(timer);
  }, [error]);
  return (
    <View style={{ gap: 12 }} className="p-4">
      <Text>{error.message}</Text>
      {!error.invalid && (
        <RelistenButton onPress={retry} disabled={!ready}>
          Retry
        </RelistenButton>
      )}
    </View>
  );
}
