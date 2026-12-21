import { ListLoadingIndicator } from '@/relisten/components/list_loading_indicator';
import {
  playlistFollowerFact,
  playlistPlaysFact,
  type PlaylistAudience,
} from '../playlist_audience';
import type { PlaylistFact } from '@/relisten/playlists/ui/playlist_row_layout';
import plur from 'plur';
import colors from 'tailwindcss/colors';
import { MaterialCommunityIcons, MaterialIcons } from '@expo/vector-icons';
import React, { type ComponentProps, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  type FlatListProps,
  type TextInputInstance,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { SearchFilterBar } from '@/relisten/components/filtering/filter_bar';
import { DisappearingHeaderScreen } from '@/relisten/components/screens/disappearing_title_screen';
import { ItemSeparator } from '@/relisten/components/item_separator';
import { RelistenButton } from '@/relisten/components/relisten_button';
import { RelistenText } from '@/relisten/components/relisten_text';
import { DownloadManager } from '@/relisten/offline/download_manager';
import { useRelistenPlayer } from '@/relisten/player/relisten_player_hooks';
import { usePlayerBottomScrollViewProps } from '@/relisten/player/ui/player_bar_layout';
import { humanDuration } from '@/relisten/playlists/playlist_format';
import { downloadedGroups, searchedGroups } from '@/relisten/playlists/playlist_group_filters';
import {
  summarizePlaylist,
  usePlaylistLayout,
  type PlaylistRowGroup,
} from '@/relisten/playlists/playlist_hooks';
import {
  isQueueable,
  playEntryAt,
  playPlaylist,
  shufflePlaylist,
} from '@/relisten/playlists/playlist_playback';
import {
  PlaylistIntroRow,
  type PlaylistScrollAnchor,
  PlaylistTextRow,
  PlaylistTrackRow,
  type PlaylistViewRow,
  playlistViewRows,
  usePlayingEntryId,
} from '@/relisten/playlists/ui/playlist_rows';
import { showToast } from '@/relisten/components/toast';
import {
  useShouldMakeNetworkRequests,
  useShouldQueueOnlyDownloadedTracks,
} from '@/relisten/util/netinfo';

/**
 * A playlist as a listener reads and plays it: the header, then its rows.
 * Shared by playlists the listener made (outside edit mode), ones they
 * follow, and public ones opened from a link, which can't be edited.
 *
 * `playlistId` is what queued tracks are attributed to, so the playing row
 * lights up; for a public playlist that isn't stored, it's the playlist's ID
 * from its snapshot.
 */
export function PlaylistReadingList({
  playlistId,
  groups,
  editable,
  downloadedOnly = false,
  search,
  header,
  emptyText,
  emptyAction,
  initialAnchor,
  onTopRowChange,
}: {
  playlistId: string;
  /** Every group, which is what Play queues. */
  groups: PlaylistRowGroup[];
  editable: boolean;
  /** Shows only downloaded tracks, and drops the guide text around them. */
  downloadedOnly?: boolean;
  search: PlaylistSearch;
  header: React.ReactElement;
  emptyText?: string;
  /** A way out of an empty playlist, such as Add Tracks. */
  emptyAction?: { label: string; onPress: () => void };
  /** A row to open with at the top, such as the one editing ended on. */
  initialAnchor?: PlaylistScrollAnchor | null;
  /** The row now at the top, or null while the header still shows. */
  onTopRowChange?: (anchor: PlaylistScrollAnchor | null) => void;
}) {
  const player = useRelistenPlayer();
  const online = useShouldMakeNetworkRequests();
  // False offline or on a playlist opened from Downloaded mode: play only
  // downloaded tracks.
  const canStream = !useShouldQueueOnlyDownloadedTracks();
  const layout = usePlaylistLayout(groups);
  const playingEntryId = usePlayingEntryId(playlistId);
  const scrollProps = usePlayerBottomScrollViewProps({});
  const listRef = useRef<FlatList<PlaylistViewRow>>(null);
  const searchInputRef = useRef<TextInputInstance>(null);
  const { query } = search;

  // The field sits under the header, so opening search scrolls up to it.
  useEffect(() => {
    if (search.isOpen) {
      listRef.current?.scrollToOffset({ offset: 0, animated: true });
      searchInputRef.current?.focus();
    }
  }, [search.isOpen]);
  // The groups update as downloads finish, which keeps Show Downloaded Only current.
  const viewRows = useMemo(
    () =>
      playlistViewRows(searchedGroups(downloadedOnly ? downloadedGroups(groups) : groups, query)),
    [groups, downloadedOnly, query]
  );
  const headerHeight = useHeaderHeight();
  const rowPositions = useRowPositions(
    listRef,
    viewRows,
    headerHeight,
    initialAnchor,
    onTopRowChange
  );
  const searching = query.trim() !== '';
  const playingSegmentId = playingEntryId
    ? layout.groups[layout.entryPositions.get(playingEntryId)?.groupIndex ?? -1]?.segment.segmentId
    : undefined;

  // Playback queues every group, even when only downloaded tracks show,
  // unless the screen can't stream.
  const play = (entryId: string) => {
    if (!playPlaylist(player, playlistId, groups, canStream, entryId)) {
      showToast('This track isn’t downloaded.');
    }
  };
  const playTimestamp = (entryId: string, seconds: number) => {
    if (!playEntryAt(player, playlistId, groups, canStream, entryId, seconds)) {
      showToast(
        canStream ? 'That part isn’t available right now.' : 'That track isn’t downloaded.'
      );
    }
  };

  return (
    <DisappearingHeaderScreen
      ScrollableComponent={PlaylistTrackList}
      ref={listRef}
      data={viewRows}
      keyExtractor={(r) => r.key}
      ListHeaderComponent={
        <>
          {header}
          {/* Search narrows the rows like Show Downloaded Only; Play still queues everything. */}
          {search.isOpen && (
            <SearchFilterBar
              search={search.setQuery}
              exitSearch={search.close}
              searchText={query}
              innerRef={searchInputRef}
              placeholder="Search this playlist"
            />
          )}
        </>
      }
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      style={rowPositions.style}
      CellRendererComponent={rowPositions.CellRendererComponent}
      onScrollBeginDrag={rowPositions.onScrollBeginDrag}
      onScrollEndDrag={rowPositions.report}
      onMomentumScrollEnd={rowPositions.report}
      ListEmptyComponent={
        !emptyText && !searching && !downloadedOnly ? (
          <ListLoadingIndicator layout="track" rows={5} />
        ) : (
          <View className="items-center px-6 py-8" style={{ gap: 12 }}>
            <RelistenText className="text-center text-gray-400">
              {searching
                ? `Nothing in this playlist matches “${query.trim()}”.`
                : downloadedOnly
                  ? 'No downloaded tracks yet.'
                  : emptyText}
            </RelistenText>
            {emptyAction && !searching && !downloadedOnly && (
              <RelistenButton onPress={emptyAction.onPress}>{emptyAction.label}</RelistenButton>
            )}
          </View>
        )
      }
      renderItem={({ item }) => {
        const linkPlaying = item.link !== undefined && item.segmentId === playingSegmentId;
        if (item.kind === 'intro') {
          return (
            <PlaylistIntroRow
              layout={layout}
              viewRow={item}
              linkPlaying={linkPlaying}
              onTimestamp={playTimestamp}
            />
          );
        }
        return item.row.status === 'text' ? (
          <PlaylistTextRow
            playlistId={playlistId}
            layout={layout}
            viewRow={item}
            editable={editable}
            linkPlaying={linkPlaying}
            onTimestamp={playTimestamp}
          />
        ) : (
          <PlaylistTrackRow
            playlistId={playlistId}
            layout={layout}
            viewRow={item}
            editable={editable}
            online={online}
            canStream={canStream}
            isCurrent={item.row.entry.entryId === playingEntryId}
            linkPlaying={linkPlaying}
            onPlay={play}
            onTimestamp={playTimestamp}
          />
        );
      }}
      {...scrollProps}
    />
  );
}

type CellProps = ComponentProps<
  NonNullable<FlatListProps<PlaylistViewRow>['CellRendererComponent']>
>;

/** How many estimated scrolls to try before showing the list wherever it is. */
const OPEN_AT_ROW_TRIES = 8;
/** How long after reaching the opening row to keep it there as rows above settle. */
const OPEN_AT_ROW_SETTLE_MS = 300;

/**
 * Tracks where rows are, for two jobs. It reports the row at the top of the
 * screen to `onTopRowChange` whenever a scroll comes to rest, and it opens the
 * list with `anchor`'s row at the top.
 *
 * The list runs under the translucent navigation bar, so the top is
 * `headerHeight` below the scroll offset; rows tucked under the bar don't
 * count. Cells record their own positions, since the list only knows which
 * rows are mounted, not where. While the first row is at the top, so is the
 * header, and there is no place to keep.
 *
 * Rows have no fixed height, and the list only renders rows near the scroll
 * position, so the opening row's position isn't known until the list scrolls
 * near it. Opening scrolls to an estimate from the nearest row that has laid
 * out, and again as closer rows lay out, until the row itself has. The list
 * stays hidden until then, so it never shows the top and jumps.
 */
function useRowPositions(
  listRef: React.RefObject<FlatList<PlaylistViewRow> | null>,
  rows: PlaylistViewRow[],
  headerHeight: number,
  anchor: PlaylistScrollAnchor | null | undefined,
  onTopRowChange: ((anchor: PlaylistScrollAnchor | null) => void) | undefined
) {
  const [target] = useState(() => (anchor ? rowIndex(rows, anchor) : -1));
  const [positioned, setPositioned] = useState(target <= 0);
  const latest = useRef({ rows, headerHeight, onTopRowChange });
  useEffect(() => {
    latest.current = { rows, headerHeight, onTopRowChange };
  }, [rows, headerHeight, onTopRowChange]);

  // Created once: FlatList remounts every cell if its cell component changes.
  const [tracker] = useState(() => {
    // By row index; a cell lays out again when rows above it change.
    const frames = new Map<number, { y: number; height: number }>();
    const opening = { pending: target > 0, tries: 0, scheduled: false };

    const finishOpening = () => {
      opening.pending = false;
      setPositioned(true);
    };

    const scrollTowardTarget = () => {
      opening.scheduled = false;
      if (!opening.pending) {
        return;
      }

      const inset = latest.current.headerHeight;
      const frame = frames.get(target);
      if (frame) {
        listRef.current?.scrollToOffset({ offset: frame.y - inset, animated: false });
        setPositioned(true);
        setTimeout(finishOpening, OPEN_AT_ROW_SETTLE_MS);
        return;
      }

      opening.tries += 1;
      const nearest = nearestFrame(frames, target);
      if (!nearest || opening.tries > OPEN_AT_ROW_TRIES) {
        finishOpening();
        return;
      }
      const estimate = nearest.y + (target - nearest.index) * averageHeight(frames);
      listRef.current?.scrollToOffset({ offset: estimate - inset, animated: false });
    };

    // Cells lay out in batches; scroll once per frame, after the batch.
    const scheduleScroll = () => {
      if (opening.pending && !opening.scheduled) {
        opening.scheduled = true;
        requestAnimationFrame(scrollTowardTarget);
      }
    };

    function CellRendererComponent({ index, onLayout, ...cell }: CellProps) {
      return (
        <View
          {...cell}
          onLayout={(event) => {
            onLayout?.(event);
            const { y, height } = event.nativeEvent.layout;
            frames.set(index, { y, height });
            scheduleScroll();
          }}
        />
      );
    }

    const report = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const { rows, headerHeight, onTopRowChange } = latest.current;
      const visibleTop = event.nativeEvent.contentOffset.y + headerHeight;
      let topIndex: number | undefined;
      for (const [index, frame] of frames) {
        // Mostly hidden under the bar counts as scrolled past.
        const onScreen = frame.y + frame.height / 2 > visibleTop;
        if (onScreen && index < rows.length && (topIndex === undefined || index < topIndex)) {
          topIndex = index;
        }
      }
      const row = topIndex === undefined || topIndex === 0 ? undefined : rows[topIndex];
      onTopRowChange?.(
        row
          ? {
              segmentId: row.segmentId,
              entryId: row.kind === 'entry' ? row.row.entry.entryId : undefined,
            }
          : null
      );
    };

    // The listener's own scroll wins over opening at the anchor.
    const onScrollBeginDrag = () => {
      if (opening.pending) {
        finishOpening();
      }
    };

    return { CellRendererComponent, report, onScrollBeginDrag };
  });

  return { ...tracker, style: positioned ? undefined : HIDDEN };
}

function nearestFrame(frames: Map<number, { y: number; height: number }>, index: number) {
  let nearest: { index: number; y: number } | undefined;
  for (const [i, frame] of frames) {
    if (nearest === undefined || Math.abs(i - index) < Math.abs(nearest.index - index)) {
      nearest = { index: i, y: frame.y };
    }
  }
  return nearest;
}

function averageHeight(frames: Map<number, { y: number; height: number }>): number {
  let total = 0;
  for (const frame of frames.values()) {
    total += frame.height;
  }
  return frames.size > 0 ? total / frames.size : 0;
}

/** The row for an anchor: its entry, or the group's first row when there is none. */
function rowIndex(rows: PlaylistViewRow[], anchor: PlaylistScrollAnchor): number {
  if (anchor.entryId !== undefined) {
    const entry = rows.findIndex(
      (row) => row.kind === 'entry' && row.row.entry.entryId === anchor.entryId
    );
    if (entry >= 0) {
      return entry;
    }
  }
  return rows.findIndex((row) => row.segmentId === anchor.segmentId);
}

const HIDDEN = { opacity: 0 };

/**
 * Search inside a playlist. The screen's toolbar opens it, which shows a
 * field above the rows; cancelling clears the query and hides the field.
 */
export interface PlaylistSearch {
  isOpen: boolean;
  query: string;
  setQuery: (query: string) => void;
  open: () => void;
  close: () => void;
}

export function usePlaylistSearch(): PlaylistSearch {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  return {
    isOpen,
    // A closed search never filters. The keyboard can still deliver a change
    // after the field closes (an autocorrection committing as it blurs), and
    // that text must not hide rows behind a field the listener can't see.
    query: isOpen ? query : '',
    setQuery,
    open: () => {
      setQuery('');
      setIsOpen(true);
    },
    close: () => setIsOpen(false),
  };
}

/**
 * The playlist's rows; a FlatList typed for DisappearingHeaderScreen, which
 * passes `ref` through to it so opening search can scroll to the top.
 */
const PlaylistTrackList = FlatList as React.ComponentType<
  FlatListProps<PlaylistViewRow> & { ref?: React.Ref<FlatList<PlaylistViewRow>> }
>;

/**
 * The header's heart, Share and Make a Copy, which every playlist shows in
 * the same places. What they do depends on whose playlist it is, so each
 * screen supplies them.
 */
export interface PlaylistHeaderActions {
  heart: PlaylistHeart;
  share: () => void;
  copy: () => void;
  /** An account action is in flight; the heart and Make a Copy wait for it. */
  busy?: boolean;
}

/** A heart in the action row: outlined, or filled red once it is on. */
export interface PlaylistHeart {
  /** What the heart does, for VoiceOver: "Favorite" or "Follow". */
  label: string;
  isOn: boolean;
  onPress: () => void;
}

/**
 * The top of a playlist, laid out like a show's header: centered title, a
 * quiet details line, then two rows of buttons. Play, Download, the heart and
 * Share are equal in the first; Shuffle and Make a Copy share the second.
 */
export function PlaylistViewHeader({
  playlistId,
  name,
  byline,
  audience,
  hasAudience = false,
  description,
  trackCount,
  groups,
  notice,
  actions,
}: {
  playlistId: string;
  name: string;
  /** "by @username", for a playlist someone else made. */
  byline?: string;
  audience?: PlaylistAudience;
  /**
   * The playlist is public, so plays and followers may load after it. Their
   * row is reserved so they don't push the buttons down when they arrive.
   */
  hasAudience?: boolean;
  description?: string;
  trackCount: number;
  groups: PlaylistRowGroup[];
  notice?: React.ReactNode;
  actions: PlaylistHeaderActions;
}) {
  const { fontScale } = useWindowDimensions();
  const player = useRelistenPlayer();
  const online = useShouldMakeNetworkRequests();
  const canStream = !useShouldQueueOnlyDownloadedTracks();
  const stats = useMemo(() => summarizePlaylist(groups), [groups]);
  const queueable = useMemo(
    () =>
      groups.reduce((n, g) => n + g.entries.filter((row) => isQueueable(row, canStream)).length, 0),
    [groups, canStream]
  );
  const canPlay = queueable > 0;
  // Rows wait on the catalog before they can play. Until that answers, the
  // playlist is still loading, not unavailable.
  const tracksLoading =
    online && groups.some((g) => g.entries.some((row) => row.status === 'loading'));
  const fullyDownloaded = stats.allDownloaded;
  const iconSize = 20 * fontScale;
  const busy = actions.busy ?? false;

  const play = () => {
    if (!playPlaylist(player, playlistId, groups, canStream)) {
      showToast(nothingPlayableMessage(canStream));
    }
  };
  const shuffle = () => {
    if (!shufflePlaylist(player, playlistId, groups, canStream)) {
      showToast(nothingPlayableMessage(canStream));
    }
  };
  const download = () => {
    for (const group of groups) {
      for (const row of group.entries) {
        if (row.sourceTrack?.supportsOfflineDownload()) {
          void DownloadManager.SHARED_INSTANCE.downloadTrack(row.sourceTrack);
        }
      }
    }
  };

  return (
    <View className="w-full items-center px-4">
      <RelistenText className="w-full pt-2 text-center text-3xl font-bold">{name}</RelistenText>
      {byline ? (
        <RelistenText className="w-full text-center text-gray-300">{byline}</RelistenText>
      ) : null}
      <View className="h-2" />
      {description ? (
        <RelistenText className="w-full pb-2 text-center text-gray-300" selectable>
          {description}
        </RelistenText>
      ) : null}
      <PlaylistStatsGrid
        facts={[
          {
            icon: 'music-note',
            label: `${trackCount.toLocaleString()} ${plur('track', trackCount)}`,
          },
          stats.durationSeconds > 0
            ? { icon: 'clock-outline', label: humanDuration(stats.durationSeconds) }
            : undefined,
          playlistPlaysFact(audience),
          playlistFollowerFact(audience),
        ].filter((fact): fact is PlaylistFact => fact !== undefined)}
        reserveSecondRow={hasAudience}
      />

      {notice}
      <View className="w-full flex-row pb-4" style={{ gap: 16 }}>
        <RelistenButton
          className="shrink basis-1/4"
          textClassName="text-l"
          icon={<MaterialIcons name="play-arrow" size={iconSize} color="white" />}
          disabled={!canPlay}
          onPress={play}
        >
          Play
        </RelistenButton>
        <RelistenButton
          accessibilityLabel="Download"
          className="shrink basis-1/4"
          disabled={fullyDownloaded || stats.downloadable === 0}
          disabledPopoverText={
            fullyDownloaded ? 'Every track is downloaded' : 'None of these tracks can be downloaded'
          }
          onPress={download}
        >
          <MaterialIcons name="file-download" size={iconSize} color="white" />
        </RelistenButton>
        <HeartButton {...actions.heart} busy={busy} iconSize={iconSize} />
        <RelistenButton
          accessibilityLabel="Share"
          className="shrink basis-1/4"
          onPress={actions.share}
        >
          <MaterialIcons name="ios-share" size={iconSize} color="white" />
        </RelistenButton>
      </View>
      <View className="w-full flex-row pb-4" style={{ gap: 16 }}>
        <RelistenButton
          className="flex-1"
          textClassName="text-l"
          icon={<MaterialIcons name="shuffle" size={iconSize} color="white" />}
          disabled={!canPlay}
          onPress={shuffle}
        >
          Shuffle
        </RelistenButton>
        <RelistenButton
          className="flex-1"
          textClassName="text-l"
          icon={<MaterialIcons name="content-copy" size={iconSize} color="white" />}
          disabled={busy}
          onPress={actions.copy}
        >
          Make a Copy
        </RelistenButton>
      </View>
      {trackCount > 0 && !canPlay && tracksLoading && (
        <View className="flex-row items-center justify-center pb-3" style={{ gap: 8 }}>
          <ActivityIndicator size="small" color="#9ca3af" />
          <RelistenText className="text-center text-sm text-gray-400">Loading tracks…</RelistenText>
        </View>
      )}
      {trackCount > 0 && !canPlay && !tracksLoading && (
        <RelistenText className="pb-3 text-center text-sm text-gray-400">
          {nothingPlayableMessage(canStream)}
        </RelistenText>
      )}
      <ItemSeparator />
    </View>
  );
}

function HeartButton({
  label,
  isOn,
  onPress,
  busy,
  iconSize,
}: PlaylistHeart & { busy: boolean; iconSize: number }) {
  return (
    <RelistenButton
      accessibilityLabel={label}
      accessibilityState={{ selected: isOn, busy }}
      className="shrink basis-1/4"
      disabled={busy}
      onPress={onPress}
    >
      <MaterialIcons
        name={isOn ? 'favorite' : 'favorite-outline'}
        size={iconSize}
        color={isOn ? 'red' : 'white'}
      />
    </RelistenButton>
  );
}

/**
 * A message in place of a playlist's rows, such as an unavailable or
 * not-yet-loaded playlist, set below the transparent header.
 */
export function PlaylistScreenNotice({ children }: { children: React.ReactNode }) {
  const headerHeight = useHeaderHeight();
  return (
    <View
      className="flex-1 items-center bg-relisten-blue-900 px-8"
      style={{ gap: 16, paddingTop: headerHeight + 24 }}
    >
      {children}
    </View>
  );
}

const GRAY_400 = colors.gray['400'];

/**
 * The playlist's numbers, two to a row with an icon each, like the facts on a
 * playlist row. With `reserveSecondRow`, an invisible row holds the place of
 * numbers that haven't arrived, or that are zero, so the height never changes.
 */
function PlaylistStatsGrid({
  facts,
  reserveSecondRow,
}: {
  facts: ReadonlyArray<PlaylistFact>;
  reserveSecondRow: boolean;
}) {
  const { fontScale } = useWindowDimensions();

  return (
    <View
      className="w-full max-w-[320px] flex-row flex-wrap pb-4"
      style={{ rowGap: 6 }}
      accessible
      accessibilityLabel={facts.map((fact) => fact.spoken ?? fact.label).join(', ')}
    >
      {facts.map((fact) => (
        <View key={fact.icon} className="w-1/2 flex-row items-center pl-6">
          <MaterialCommunityIcons name={fact.icon} size={15 * fontScale} color={GRAY_400} />
          <RelistenText className="pl-1.5 text-gray-300">{fact.label}</RelistenText>
        </View>
      ))}
      {reserveSecondRow && facts.length <= 2 && (
        <View className="w-full flex-row items-center opacity-0" importantForAccessibility="no">
          <MaterialCommunityIcons name="play" size={15 * fontScale} />
          <RelistenText> </RelistenText>
        </View>
      )}
    </View>
  );
}

/** The empty-list text for a playlist whose rows haven't arrived yet. */
export function notLoadedText(online: boolean) {
  return online ? undefined : 'Connect to the internet to load this playlist.';
}

function nothingPlayableMessage(canStream: boolean) {
  return canStream
    ? 'None of these recordings are available right now.'
    : 'None of these tracks are downloaded.';
}
