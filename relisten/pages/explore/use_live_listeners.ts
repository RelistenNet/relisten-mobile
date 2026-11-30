import { useRelistenApi } from '@/relisten/api/context';
import type { LiveSummaryResource } from '@/relisten/api/catalog/resources';
import { liveListeners, type LiveListeners } from '@/relisten/pages/explore/live_listeners';
import { Artist } from '@/relisten/realm/models/artist';
import { useArtists } from '@/relisten/realm/models/artist_repo';
import { useEffect, useMemo, useState } from 'react';

/** The server window closes each minute and Cloudflare caches until then. */
const REFRESH_MS = 60_000;

/** "11-29": the API's `month_day`, today in the listener's time zone. */
function todayMonthDay(now = new Date()) {
  return `${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

/**
 * Who is listening now, refreshed each minute while mounted. Undefined until
 * the first response, and it stays undefined if requests fail, so callers can
 * hide rather than show a stale or empty count.
 */
export function useLiveListeners(): LiveListeners<Artist> | undefined {
  const { apiClient } = useRelistenApi();
  const artists = useArtists();
  const [summary, setSummary] = useState<LiveSummaryResource>();

  useEffect(() => {
    let active = true;

    const load = async () => {
      const response = await apiClient.liveSummary(todayMonthDay());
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
  }, [apiClient]);

  return useMemo(() => {
    if (!summary) {
      return undefined;
    }

    const artistByUuid = new Map([...artists.data].map((artist) => [artist.uuid, artist]));
    return liveListeners(summary, artistByUuid);
  }, [summary, artists.data]);
}
