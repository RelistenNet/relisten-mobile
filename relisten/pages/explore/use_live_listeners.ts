import type { LiveSummaryDetail } from '@/relisten/api/client';
import { useRelistenApi } from '@/relisten/api/context';
import type { LiveSummaryResource } from '@/relisten/api/catalog/resources';
import {
  summarizeLiveListeners,
  type LiveListeners,
} from '@/relisten/pages/explore/live_listeners';
import { Artist } from '@/relisten/realm/models/artist';
import { monthDayOf } from '@/relisten/realm/models/shows/today_shows_repo';
import { ensureCatalogArtists } from '@/relisten/realm/catalog_artists';
import { useQuery, useRealm } from '@/relisten/realm/schema';
import { useShouldMakeNetworkRequests } from '@/relisten/util/netinfo';
import { parseUuidTypedId } from '@/relisten/util/typed_uuid_id';
import { useIsFocused } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';

/** The server window closes each minute and Cloudflare caches until then. */
const REFRESH_MS = 60_000;
/** Older than this, a cached summary no longer describes who is listening now. */
const STALE_MS = 2 * REFRESH_MS;

/**
 * The last summary of each detail level any screen received, so returning to
 * Explore or opening the Live screen shows it at once and waits out the rest
 * of its minute instead of fetching again.
 */
const cachedSummaries = new Map<
  LiveSummaryDetail,
  { summary: LiveSummaryResource; fetchedAt: number }
>();

/** The newest cached summary that has what `detail` needs and isn't stale. */
function freshCachedSummary(detail: LiveSummaryDetail) {
  // A full summary has everything a preview has, so a preview can use it.
  const candidates = detail === 'full' ? ['full' as const] : (['preview', 'full'] as const);
  const newest = candidates
    .map((candidate) => cachedSummaries.get(candidate))
    .filter((entry) => entry !== undefined)
    .sort((a, b) => b.fetchedAt - a.fetchedAt)[0];

  return newest && Date.now() - newest.fetchedAt < STALE_MS ? newest : undefined;
}

export interface LiveListenersState {
  /** Undefined until a summary arrives. */
  live: LiveListeners<Artist> | undefined;
  /** True until the first response, so sections can hold their space. */
  loading: boolean;
  /** The last request failed and there is no summary to show. */
  failed: boolean;
  /** Always Offline or no network, so nothing is fetched. */
  offline: boolean;
  retry: () => void;
}

/**
 * Who is listening now, refreshed each minute. It polls only while the screen
 * is focused, the app is in the foreground and the network can be used, so a
 * phone left on Explore while playing in the background doesn't keep fetching.
 * A failed refresh keeps the last summary.
 */
export function useLiveListeners(detail: LiveSummaryDetail): LiveListenersState {
  const { apiClient } = useRelistenApi();
  const realm = useRealm();
  const [summary, setSummary] = useState(() => freshCachedSummary(detail)?.summary);
  const [failed, setFailed] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  // Tab roots stay mounted under pushed screens and other tabs, so polling
  // follows focus rather than mount.
  const focused = useIsFocused();
  const appActive = useAppIsActive();
  const online = useShouldMakeNetworkRequests();
  const polling = focused && appActive && online;

  useEffect(() => {
    if (!polling) {
      return;
    }

    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const load = async () => {
      const response = await apiClient.liveSummary(monthDayOf(), detail);
      if (!active) {
        return;
      }

      if (response.data) {
        // Listeners can be on artists outside the browse list. A summary whose
        // artists can't be fetched still shows the ones already stored.
        await ensureCatalogArtists(realm, apiClient, summaryArtistUuids(response.data)).catch(
          () => undefined
        );
        if (!active) {
          return;
        }

        cachedSummaries.set(detail, { summary: response.data, fetchedAt: Date.now() });
        setSummary(response.data);
        setFailed(false);
      } else {
        setFailed(true);
      }

      timer = setTimeout(() => void load(), REFRESH_MS);
    };

    // Chained timeouts rather than an interval, so a slow request never
    // overlaps the next one.
    const cached = freshCachedSummary(detail);
    const wait = cached ? Math.max(0, REFRESH_MS - (Date.now() - cached.fetchedAt)) : 0;
    timer = setTimeout(() => void load(), wait);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [apiClient, detail, polling, realm, retryCount]);

  const live = useLiveSummaryArtists(summary);

  return {
    live,
    loading: !summary && !failed && online,
    failed: !summary && failed,
    offline: !online,
    retry: () => {
      setFailed(false);
      setRetryCount((count) => count + 1);
    },
  };
}

/**
 * Maps the summary onto the artists it names, looked up by ID. The poll
 * fetches any the device doesn't have before it publishes a summary.
 */
function useLiveSummaryArtists(summary: LiveSummaryResource | undefined) {
  const artistUuids = useMemo(() => (summary ? summaryArtistUuids(summary) : []), [summary]);
  const artists = useQuery(Artist, (rows) => rows.filtered('uuid IN $0', artistUuids), [
    artistUuids,
  ]);

  return useMemo(() => {
    if (!summary) {
      return undefined;
    }

    const artistByUuid = new Map([...artists].map((artist) => [artist.uuid, artist]));
    return summarizeLiveListeners(summary, artistByUuid);
  }, [summary, artists]);
}

function summaryArtistUuids(summary: LiveSummaryResource) {
  const ids = [
    ...summary.artists.map((entry) => entry.artist_id),
    ...summary.shows.map((entry) => entry.show.artist_id),
    ...summary.deep_cuts.map((entry) => entry.show.artist_id),
  ];

  return [
    ...new Set(
      ids.map((id) => parseUuidTypedId(id, 'artist')).filter((uuid): uuid is string => !!uuid)
    ),
  ];
}

/** Whether the app is in the foreground; background audio keeps JS running. */
function useAppIsActive() {
  const [active, setActive] = useState(AppState.currentState === 'active');

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      setActive(state === 'active');
    });

    return () => subscription.remove();
  }, []);

  return active;
}
