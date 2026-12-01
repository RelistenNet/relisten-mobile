import { useRelistenApi } from '@/relisten/api/context';
import type { LiveSummaryResource } from '@/relisten/api/catalog/resources';
import {
  summarizeLiveListeners,
  type LiveListeners,
} from '@/relisten/pages/explore/live_listeners';
import { Artist } from '@/relisten/realm/models/artist';
import { useArtists } from '@/relisten/realm/models/artist_repo';
import { monthDayOf } from '@/relisten/realm/models/shows/today_shows_repo';
import { useIsFocused } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';

/** The server window closes each minute and Cloudflare caches until then. */
const REFRESH_MS = 60_000;

/**
 * The last summary any screen received. Explore and the Live screen each poll,
 * so the Live screen opens on what Explore already showed instead of blank, and
 * replaces it with its own first response.
 */
let lastSummary: LiveSummaryResource | undefined;

export interface LiveListenersState {
  /** Undefined until a summary arrives. */
  live: LiveListeners<Artist> | undefined;
  /** True until the first response, so sections can hold their space. */
  loading: boolean;
}

/**
 * Who is listening now, refreshed each minute while the screen is focused. A
 * failed first request ends loading with no summary, so callers hide; a failed
 * refresh keeps the last summary.
 */
export function useLiveListeners(): LiveListenersState {
  const { apiClient } = useRelistenApi();
  const artists = useArtists();
  const [summary, setSummary] = useState(lastSummary);
  const [failed, setFailed] = useState(false);
  // Tab roots stay mounted under pushed screens and other tabs, so polling
  // follows focus rather than mount.
  const focused = useIsFocused();

  useEffect(() => {
    if (!focused) {
      return;
    }

    let active = true;

    const load = async () => {
      const response = await apiClient.liveSummary(monthDayOf());
      if (!active) {
        return;
      }

      if (response.data) {
        lastSummary = response.data;
        setSummary(response.data);
      } else {
        setFailed(true);
      }
    };

    void load();
    const interval = setInterval(() => void load(), REFRESH_MS);

    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [apiClient, focused]);

  const live = useMemo(() => {
    if (!summary) {
      return undefined;
    }

    const artistByUuid = new Map([...artists.data].map((artist) => [artist.uuid, artist]));
    return summarizeLiveListeners(summary, artistByUuid);
  }, [summary, artists.data]);

  return { live, loading: !summary && !failed };
}
