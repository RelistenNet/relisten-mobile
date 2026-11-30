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
 * Who is listening now, refreshed each minute while the screen is focused. Undefined until
 * the first successful response, so callers hide instead of showing an empty
 * count; a failed refresh keeps the last summary.
 */
export function useLiveListeners(): LiveListeners<Artist> | undefined {
  const { apiClient } = useRelistenApi();
  const artists = useArtists();
  const [summary, setSummary] = useState<LiveSummaryResource>();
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
      if (active && response.data) {
        setSummary(response.data);
      }
    };

    void load();
    const interval = setInterval(() => void load(), REFRESH_MS);

    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [apiClient, focused]);

  return useMemo(() => {
    if (!summary) {
      return undefined;
    }

    const artistByUuid = new Map([...artists.data].map((artist) => [artist.uuid, artist]));
    return summarizeLiveListeners(summary, artistByUuid);
  }, [summary, artists.data]);
}
