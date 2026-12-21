import { RefreshContextProvider } from '@/relisten/components/refresh_context';
import { RelistenText } from '@/relisten/components/relisten_text';
import { type HistorySelection } from '@/relisten/history/history_selection';
import { usePlaylistsEnabled } from '@/relisten/feature_gates/playlists_gate';
import {
  RelistenSectionList,
  type RelistenSectionData,
  type RelistenSectionListProps,
} from '@/relisten/components/relisten_section_list';
import { ListeningHistoryRow } from '@/relisten/history/listening_history_row';
import { type PagedListeningHistory } from '@/relisten/history/use_paged_listening_history';
import { PlaybackHistoryEntry } from '@/relisten/realm/models/history/playback_history_entry';
import { type ListRenderItem } from '@shopify/flash-list';
import dayjs from 'dayjs';
import { type ReactElement, useCallback, useMemo } from 'react';

type ListeningHistoryListProps = Omit<
  RelistenSectionListProps<PlaybackHistoryEntry>,
  'data' | 'onEndReached' | 'renderItem'
> & {
  history: PagedListeningHistory;
  selection?: HistorySelection;
  onStartSelection?: (entryUuid: string) => void;
};

export function ListeningHistoryList({
  history,
  selection,
  onStartSelection,
  stickySectionHeadersEnabled = true,
  ...props
}: ListeningHistoryListProps) {
  // Selecting history rows only adds them to a playlist.
  const startSelection = usePlaylistsEnabled() ? onStartSelection : undefined;
  const sections = useMemo<RelistenSectionData<PlaybackHistoryEntry>>(() => {
    const byDate = new Map<string, PlaybackHistoryEntry[]>();

    for (const entry of history.entries) {
      const date = dayjs(entry.playbackStartedAt).format('LL');
      const entries = byDate.get(date);
      if (entries) {
        entries.push(entry);
      } else {
        byDate.set(date, [entry]);
      }
    }

    return [...byDate].map(([date, entries]) => {
      const totalDuration = entries.reduce(
        (total, entry) => total + (entry.sourceTrack.duration || 0),
        0
      );
      return {
        sectionKey: date,
        sectionTitle: `${date} · ${dayjs.duration(totalDuration, 'seconds').humanize()}`,
        data: entries,
      };
    });
  }, [history.entries]);

  const renderItem = useCallback(
    ({ item }: Parameters<ListRenderItem<PlaybackHistoryEntry>>[0]): ReactElement => (
      <ListeningHistoryRow entry={item} selection={selection} onStartSelection={startSelection} />
    ),
    [startSelection, selection]
  );

  return (
    <RefreshContextProvider networkBackedResults={history.sync}>
      <RelistenSectionList
        loadingLayout="track"
        ListFooterComponent={
          !history.totalCount && !history.sync?.isNetworkLoading && !history.sync?.errors ? (
            <RelistenText className="p-6 text-center">No listening history yet</RelistenText>
          ) : undefined
        }
        {...props}
        pullToRefresh={!!history.sync && props.pullToRefresh}
        data={sections}
        onEndReached={history.hasMore ? history.loadMore : undefined}
        onEndReachedThreshold={0.4}
        renderItem={renderItem}
        extraData={selection}
        stickySectionHeadersEnabled={stickySectionHeadersEnabled}
      />
    </RefreshContextProvider>
  );
}
