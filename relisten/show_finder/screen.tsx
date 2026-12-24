import { Stack } from 'expo-router';
import { restore, useFinderHistory } from './use_finder_history';
import { Recents } from './recents';
import { finderRollout } from './rollout';
import { useEffect, useState, useMemo } from 'react';
import { ActivityIndicator, FlatList, Pressable, View } from 'react-native';
import { useShouldMakeNetworkRequests } from '@/relisten/util/netinfo';
import { RelistenText as Text } from '@/relisten/components/relisten_text';
import { RelistenButton } from '@/relisten/components/relisten_button';
import { useFinderSelection } from './use_finder_selection';
import { PlaylistToolbar } from './playlist';
import { SelectionControls } from './selection';
import { unavailableSongs } from './query';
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
  const history = useFinderHistory(artist.uuid, finderRollout(artist).discovery);
  return history ? <Search artist={artist} history={history} /> : <ActivityIndicator />;
}

function useSongChoices(artist: Artist) {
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
  return { songs, options };
}

function Search({
  artist,
  history,
}: {
  artist: Artist;
  history: NonNullable<ReturnType<typeof useFinderHistory>>;
}) {
  const [showRecents, setShowRecents] = useState(false);
  const [revision, setRevision] = useState(0);
  const { query, labels: names } = history.active;
  const { songs, options } = useSongChoices(artist);
  const labels = useMemo(
    () => ({ ...names, ...Object.fromEntries(options.map((o) => [o.id, o.name])) }),
    [names, options]
  );
  function apply(q: FinderQuery, extra?: Record<string, string>) {
    cancel();
    history.save(q, { ...labels, ...extra });
  }
  const online = useShouldMakeNetworkRequests();
  const results = useResults(artist.uuid, query, online);
  const { rows, total, cursor, loading, load, years } = results;
  const { selection, cancel, collecting, selectAll, stopCollecting, start, setChecked } =
    useFinderSelection(results, online);
  let error = results.error;
  let filterLabels = labels;
  if (error?.invalid && options.length && !songs.isNetworkLoading && !songs.errors?.length) {
    const missing = unavailableSongs(query, options);
    if (missing.length) {
      filterLabels = { ...labels };
      for (const id of missing) filterLabels[id] = (labels[id] ?? 'Song') + ' (unavailable)';
      const names = missing.map((id) => labels[id] ?? 'Unknown song').join(', ');
      error = { ...error, message: 'Replace or remove ' + names + ' to search again.' };
    }
  }
  let summary = artist.name;
  let action;
  if (selection) {
    summary =
      rows.length.toLocaleString() +
      (cursor ? ' of ' + total?.toLocaleString() : '') +
      (rows.length === 1 && !cursor ? ' show loaded' : ' shows loaded');
    if (collecting)
      action = (
        <Action label={error ? 'Cancel select all' : 'Stop loading'} press={stopCollecting} />
      );
    else if (cursor && !loading && !error)
      action = <Action label="Select all matches" press={selectAll} />;
  } else if (total !== undefined) {
    summary = total.toLocaleString() + ' ' + artist.name + (total === 1 ? ' show' : ' shows');
    if (
      !error?.restart &&
      finderRollout(artist).playlists &&
      rows.some((row) => row.files.length)
    ) {
      action = <Action label="Select tracks" press={start} />;
    }
  }
  const padding = usePlayerBottomScrollViewProps();
  return (
    <View className="flex-1 bg-relisten-blue-900">
      <Stack.Screen
        options={{
          title: selection ? '' : 'Show Finder',
          headerBackVisible: !selection,
          headerTransparent: false,
        }}
      />
      {showRecents && (
        <Recents
          recent={history.recent}
          close={() => setShowRecents(false)}
          clear={() => {
            history.clear();
            setShowRecents(false);
          }}
          choose={(entry) => {
            setShowRecents(false);
            setRevision((r) => r + 1);
            apply(restore(entry.query), entry.labels);
          }}
        />
      )}
      {selection ? (
        <>
          <PlaylistToolbar
            rows={rows}
            checked={selection.checked}
            query={query}
            cancel={cancel}
            busy={collecting || !online}
            refresh={() => apply({ ...query })}
          />
          {!collecting && (
            <SelectionControls rows={rows} query={query} labels={labels} apply={setChecked} />
          )}
        </>
      ) : (
        <Toolbar
          key={revision}
          history={() => setShowRecents(true)}
          artist={artist}
          query={query}
          bins={years}
          labels={filterLabels}
          songs={options}
          loading={songs.isNetworkLoading}
          apply={apply}
        />
      )}
      <View
        style={{ columnGap: 8, minHeight: 48 }}
        className="flex-row flex-wrap items-center justify-between content-center px-4"
      >
        <Text className="font-bold text-relisten-blue-200">{summary}</Text>
        {!online && <Text>Offline</Text>}
        {(online || collecting) && action}
      </View>
      {error && online && rows.length > 0 && (
        <Retry
          error={error}
          retry={() => {
            if (error.restart) cancel();
            load();
          }}
        />
      )}
      <FlatList
        key={JSON.stringify(query)}
        {...padding}
        data={rows}
        keyExtractor={(row) => row.fields.uuid}
        renderItem={({ item }) => (
          <ShowResult sort={query.sort} row={item} artist={artist} selection={selection} />
        )}
        onEndReachedThreshold={0.6}
        onEndReached={() => {
          if (online && cursor && !error && !loading && !collecting) void load();
        }}
        ListEmptyComponent={
          total === 0 ? (
            <Text className="p-6 text-center">No matches. Try a wider range or fewer songs.</Text>
          ) : undefined
        }
        ListFooterComponent={
          loading ? (
            <ActivityIndicator color="white" className="my-6" />
          ) : error && online && !rows.length ? (
            <Retry error={error} retry={load} />
          ) : online && cursor && !error && !collecting ? (
            <View className="items-center py-2">
              <Action label="Load more" press={load} />
            </View>
          ) : undefined
        }
      />
    </View>
  );
}

function Action({ label, press }: { label: string; press: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={press} className="min-h-[44px] justify-center">
      <Text className="font-bold text-relisten-blue-400">{label}</Text>
    </Pressable>
  );
}

function Retry({ error, retry }: { error: SearchFailure; retry: () => void }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    setReady(false);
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
