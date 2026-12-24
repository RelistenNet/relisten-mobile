import { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, View } from 'react-native';
import { useShouldMakeNetworkRequests } from '@/relisten/util/netinfo';
import { RelistenText as Text } from '@/relisten/components/relisten_text';
import { RelistenButton } from '@/relisten/components/relisten_button';
import { FilterChip } from '@/relisten/components/filtering/filter_chip';
import { FilterStrip } from '@/relisten/components/filtering/filter_bar';
import { usePlayerBottomScrollViewProps } from '@/relisten/player/ui/player_bar_layout';
import type { Artist } from '@/relisten/realm/models/artist';
import { useSongs } from '@/relisten/realm/models/song_repo';
import { NormalizedSong } from '@/relisten/realm/models/catalog';
import { retainShortCatalogId } from '@/relisten/api/catalog/identity';
import type { FinderQuery } from '@/relisten/api/catalog/show_finder';
import { ChoicePicker } from './picker';
import { ShowResult } from './result';
import { useResults } from './use_results';
import type { SearchFailure } from './pages';

export function FinderScreen({ artist }: { artist: Artist }) {
  const [query, setQuery] = useState<FinderQuery>({});
  const [picking, setPicking] = useState(false);
  const songs = useSongs(artist.uuid);
  const options = songs.data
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
    .sort((a, b) => b.count - a.count);
  return (
    <View className="flex-1 bg-relisten-blue-900">
      <View className="flex-row items-center bg-relisten-blue-800 py-3 pl-4">
        <FilterStrip>
          <FilterChip onPress={() => setPicking(true)}>+ Song</FilterChip>
          {query.songs?.map((rule) => (
            <FilterChip
              key={rule.key}
              selected
              onPress={() => setQuery({ ...query, songs: query.songs?.filter((s) => s !== rule) })}
            >
              {options.find((o) => o.id === rule.song_id)?.name} {'\u00d7'}
            </FilterChip>
          ))}
        </FilterStrip>
      </View>
      <Results key={JSON.stringify(query)} artist={artist} query={query} />
      {picking && (
        <ChoicePicker
          title="Find a song"
          choices={options}
          loading={songs.isNetworkLoading}
          onClose={() => setPicking(false)}
          onPick={(choice) => {
            setPicking(false);
            setQuery({
              ...query,
              songs: [...(query.songs ?? []), { key: String(Date.now()), song_id: choice.id }],
            });
          }}
        />
      )}
    </View>
  );
}

function Results({ artist, query }: { artist: Artist; query: FinderQuery }) {
  const online = useShouldMakeNetworkRequests();
  const { rows, total, cursor, error, loading, load } = useResults(artist.uuid, query, online);
  const padding = usePlayerBottomScrollViewProps();
  return (
    <>
      <View className="flex-row items-center justify-between px-4 py-3">
        <Text className="font-bold text-relisten-blue-200">
          {total === undefined
            ? artist.name
            : total.toLocaleString() + ' ' + artist.name + (total === 1 ? ' show' : ' shows')}
        </Text>
        {!online && <Text>Offline</Text>}
      </View>
      <FlatList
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
    </>
  );
}

function Retry({ error, retry }: { error: SearchFailure; retry: () => void }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setReady(true), Math.max(0, (error.retryAt ?? 0) - Date.now()));
    return () => clearTimeout(timer);
  }, [error]);
  return (
    <View className="gap-3 p-4">
      <Text>{error.message}</Text>
      {!error.invalid && (
        <RelistenButton onPress={retry} disabled={!ready}>
          Retry
        </RelistenButton>
      )}
    </View>
  );
}
