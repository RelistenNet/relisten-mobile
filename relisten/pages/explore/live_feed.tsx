import { useRelistenApi } from '@/relisten/api/context';
import { decodeUuidCatalogId } from '@/relisten/api/catalog/identity';
import type { LiveHistoryResource } from '@/relisten/api/catalog/resources';
import Flex from '@/relisten/components/flex';
import { RelistenText } from '@/relisten/components/relisten_text';
import { Stagger } from '@/relisten/components/Stagger';
import { RelistenBlue } from '@/relisten/relisten_blue';
import { MotiView } from 'moti';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { List as ListContentLoader } from 'react-content-loader/native';
import { View } from 'react-native';
import { FadeInRight, FadeOutDown } from 'react-native-reanimated';
import TimeAgo from 'react-timeago';
import { ShowLink } from '@/relisten/util/push_show';
import { useIsFocused } from 'expo-router';
import { useArtists } from '@/relisten/realm/models/artist_repo';
import { groupByUuid } from '@/relisten/util/group_by';

interface HistoryState {
  isLoading: boolean;
  data: LiveHistoryResource[];
  error?: string;
}

function mergeHistory(incoming: LiveHistoryResource[], previous: LiveHistoryResource[]) {
  const seen = new Set<number>();
  const merged: LiveHistoryResource[] = [];
  for (const event of [...incoming].reverse().concat(previous)) {
    if (!seen.has(event.sequence)) {
      seen.add(event.sequence);
      merged.push(event);
    }
    if (merged.length === 200) {
      break;
    }
  }
  return merged;
}

const formatterFn = (value: number, unit: string) => value + unit.slice(0, 1);

/**
 * Tracks people started in the last hour, newest first, polled every seven
 * seconds while the screen is focused. Each row opens that show in the current tab.
 */
export function LiveFeed() {
  const { apiClient } = useRelistenApi();
  const [state, setState] = useState<HistoryState>({ isLoading: true, data: [] });
  const artistsResults = useArtists();

  // Live stays mounted under a show opened from it, so poll only while focused.
  // A refocus starts from the newest events and merges by sequence.
  const focused = useIsFocused();

  useEffect(() => {
    if (!focused) {
      return;
    }

    let active = true;
    let pending = false;
    let afterSequence: number | undefined;

    const poll = async () => {
      if (pending) {
        return;
      }
      pending = true;
      const response = await apiClient.liveHistory(afterSequence);
      pending = false;
      if (!active) {
        return;
      }
      if (response.error || !response.data) {
        setState((current) => ({
          ...current,
          isLoading: false,
          error: response.error?.message ?? 'Could not load recent activity.',
        }));
        return;
      }

      const events = response.data;
      afterSequence = events.at(-1)?.sequence ?? afterSequence;
      setState((current) => ({
        isLoading: false,
        data: mergeHistory(events, current.data),
      }));
    };

    void poll();
    const interval = setInterval(() => void poll(), 7000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [apiClient, focused]);

  const artistByUuid = useMemo(() => {
    return groupByUuid([...artistsResults.data]);
  }, [artistsResults.data]);

  if ((state.isLoading && !state.data.length) || artistsResults.isNetworkLoading) {
    return (
      <View className="w-full p-4">
        <ListContentLoader
          backgroundColor={RelistenBlue[800]}
          foregroundColor={RelistenBlue[700]}
        />
      </View>
    );
  }

  return (
    <View className="pt-2">
      {state.error && <RelistenText cn="p-2 text-red-300">{state.error}</RelistenText>}
      <Flex cn="gap-2" column>
        <Stagger
          enterDirection={-1}
          entering={() => FadeInRight.springify()}
          exiting={() => FadeOutDown.springify()}
        >
          {state.data.map((item) => {
            const artist = artistByUuid[decodeUuidCatalogId(item.show.artist_id, 'artist')];

            if (!artist) {
              return null;
            }

            return (
              <ShowLink
                show={{
                  artist,
                  showUuid: decodeUuidCatalogId(item.show.id, 'show'),
                  sourceUuid: decodeUuidCatalogId(item.track.source_id, 'source'),
                }}
                key={item.sequence}
              >
                <MotiView className="relative flex w-[98%] flex-col border border-white/20 p-2">
                  <RelistenText cn="font-semibold">{item.track.title}</RelistenText>
                  <RelistenText cn="text-gray-300">{artist.name}</RelistenText>
                  <RelistenText cn="text-gray-400 text-sm">
                    {item.show.display_date}
                    {item.show.imported_venue && (
                      <>
                        &nbsp;{item.show.imported_venue.name} {item.show.imported_venue.location}
                      </>
                    )}
                  </RelistenText>
                  <RelistenText cn="text-gray-400 text-xs absolute top-5 right-2">
                    {item.app_type}
                  </RelistenText>
                  <TimeAgo
                    date={item.played_at}
                    formatter={formatterFn}
                    component={({ children }: { children?: ReactNode }) => (
                      <RelistenText cn="text-gray-400 text-xs absolute top-2 right-2">
                        {children}
                      </RelistenText>
                    )}
                  />
                </MotiView>
              </ShowLink>
            );
          })}
        </Stagger>
      </Flex>
    </View>
  );
}
