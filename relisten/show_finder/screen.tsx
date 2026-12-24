import { Stack } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAccountScope } from '@/relisten/accounts/account_context';
import { readHistory, remember, type RecentSearch } from './history';
import { Recents } from './recents';
import { finderRollout } from './rollout';
import { useEffect, useState, useMemo } from 'react';
import { ActivityIndicator, FlatList, Pressable, View } from 'react-native';
import { useShouldMakeNetworkRequests } from '@/relisten/util/netinfo';
import { RelistenText as Text } from '@/relisten/components/relisten_text';
import { RelistenButton } from '@/relisten/components/relisten_button';
import { matchingIds, type MatchedFile } from './files';
import { PlaylistToolbar } from './playlist';
import { SelectionControls } from './selection';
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
  const { scopeId } = useAccountScope();
  const storageKey = 'show-finder:v1:' + scopeId + ':' + artist.uuid;
  const [initial, setInitial] = useState<RecentSearch[]>();
  const discovery = finderRollout(artist).discovery;
  useEffect(() => {
    let current = true;
    void AsyncStorage.getItem(storageKey)
      .then((raw) => readHistory(raw, discovery))
      .catch(() => [])
      .then((saved) => {
        if (current) setInitial(saved);
      });
    return () => {
      current = false;
    };
  }, [storageKey, discovery]);
  return initial ? (
    <Search artist={artist} initial={initial} storageKey={storageKey} />
  ) : (
    <ActivityIndicator />
  );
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

function restore(query: FinderQuery): FinderQuery {
  return query.sort?.by === 'random' ? { ...query, seed: String(Date.now()) } : query;
}
function Search({
  artist,
  initial,
  storageKey,
}: {
  artist: Artist;
  initial: RecentSearch[];
  storageKey: string;
}) {
  const [checked, setChecked] = useState<Set<string>>();
  const [recent, setRecent] = useState(initial);
  const [history, showHistory] = useState(false);
  const [revision, setRevision] = useState(0);
  const [query, setQuery] = useState<FinderQuery>(() => restore(initial[0]?.query ?? {}));
  const [names, setNames] = useState<Record<string, string>>(initial[0]?.labels ?? {});
  function persist(entries: RecentSearch[]) {
    setRecent(entries);
    void AsyncStorage.setItem(storageKey, JSON.stringify(entries)).catch(() => {});
  }
  const { songs, options } = useSongChoices(artist);
  const labels = useMemo(
    () => ({ ...names, ...Object.fromEntries(options.map((o) => [o.id, o.name])) }),
    [names, options]
  );
  function apply(q: FinderQuery, extra?: Record<string, string>) {
    setChecked(undefined);
    const entries = remember(recent, q, { ...labels, ...extra });
    persist(entries);
    setNames(entries[0].labels);
    setQuery(q);
  }
  const online = useShouldMakeNetworkRequests();
  const { rows, total, cursor, error, loading, load, years, collect, collecting, stop } =
    useResults(artist.uuid, query, online);
  const selecting = checked && rows.length && !error?.restart ? checked : undefined;
  function toggle(files: MatchedFile[]) {
    if (!selecting || collecting) return;
    const next = new Set(selecting);
    const remove = files.every((file) => next.has(file.track.id));
    for (const { track } of files) {
      if (remove) next.delete(track.id);
      else next.add(track.id);
    }
    setChecked(next);
  }
  function cancel() {
    if (collecting) stop();
    setChecked(undefined);
  }
  let summary = artist.name;
  let action;
  if (selecting) {
    summary =
      rows.length.toLocaleString() +
      (cursor ? ' of ' + total?.toLocaleString() : '') +
      (rows.length === 1 && !cursor ? ' show loaded' : ' shows loaded');
    if (collecting) action = <Action label="Stop loading" press={stop} />;
    else if (cursor && !loading && !error) {
      action = (
        <Action
          label="Select all matches"
          press={async () => {
            const all = await collect();
            if (all) setChecked(matchingIds(all));
          }}
        />
      );
    }
  } else if (total !== undefined) {
    summary = total.toLocaleString() + ' ' + artist.name + (total === 1 ? ' show' : ' shows');
    if (
      !error?.restart &&
      finderRollout(artist).playlists &&
      rows.some((row) => row.files.length)
    ) {
      action = <Action label="Select tracks" press={() => setChecked(matchingIds(rows))} />;
    }
  }
  const padding = usePlayerBottomScrollViewProps();
  return (
    <View className="flex-1 bg-relisten-blue-900">
      <Stack.Screen
        options={{
          title: selecting ? '' : 'Show Finder',
          headerBackVisible: !selecting,
          headerTransparent: false,
        }}
      />
      {history && (
        <Recents
          recent={recent}
          close={() => showHistory(false)}
          clear={() => {
            persist([]);
            showHistory(false);
          }}
          choose={(entry) => {
            showHistory(false);
            setRevision((r) => r + 1);
            apply(restore(entry.query), entry.labels);
          }}
        />
      )}
      {selecting ? (
        <>
          <PlaylistToolbar
            rows={rows}
            checked={selecting}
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
          history={() => showHistory(true)}
          artist={artist}
          query={query}
          bins={years}
          labels={labels}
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
        {!online ? <Text>Offline</Text> : action}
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
        maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
        {...padding}
        data={rows}
        keyExtractor={(row) => row.fields.uuid}
        renderItem={({ item }) => (
          <ShowResult
            row={item}
            artist={artist}
            selection={selecting ? { checked: selecting, toggle } : undefined}
          />
        )}
        onEndReachedThreshold={0.6}
        onEndReached={() => {
          if (cursor && !error && !loading && !collecting) void load();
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
