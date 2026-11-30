import type { LiveSummaryResource } from '@/relisten/api/catalog/resources';
import { parseUuidTypedId } from '@/relisten/util/typed_uuid_id';

export interface LiveArtist<TArtist> {
  artist: TArtist;
  /** Estimated people listening to this artist now. */
  listeners: number;
  /** How many different shows those listeners are spread across. */
  showCount: number;
  topShow: {
    showUuid: string;
    sourceUuid: string;
    displayDate: string;
    venueName?: string;
    isOnThisDay: boolean;
  } | null;
}

export interface LiveListeners<TArtist> {
  listeners: number;
  /** The window the estimate covers, as the server reported it. */
  windowMinutes: number;
  artists: LiveArtist<TArtist>[];
}

/**
 * People listening ≈ listened time ÷ window length (Little's law), the same
 * estimate the website uses. The server counts every started track as played
 * through, so the figure runs high and is shown as "~N".
 */
export function estimateListeners(listenedSeconds: number, windowMinutes: number) {
  return listenedSeconds / 60 / Math.max(1, windowMinutes);
}

/**
 * Maps the summary onto artists the app knows, ordered by estimated listeners.
 * The server ranks by plays, so re-sorting keeps the order consistent with the
 * numbers shown. Artists missing from `artistByUuid` are dropped.
 */
export function summarizeLiveListeners<TArtist>(
  summary: LiveSummaryResource,
  artistByUuid: ReadonlyMap<string, TArtist>
): LiveListeners<TArtist> {
  const artists: LiveArtist<TArtist>[] = [];

  for (const entry of summary.artists) {
    // Parse rather than decode: one malformed ID in a public summary drops
    // that artist instead of failing the whole section.
    const artistUuid = parseUuidTypedId(entry.artist_id, 'artist');
    const artist = artistUuid ? artistByUuid.get(artistUuid) : undefined;
    if (!artist) {
      continue;
    }

    const top = entry.top_show;
    const showUuid = top ? parseUuidTypedId(top.show.id, 'show') : null;
    const sourceUuid = top ? parseUuidTypedId(top.source.id, 'source') : null;

    artists.push({
      artist,
      listeners: estimateListeners(entry.listened_seconds, summary.window_minutes),
      showCount: entry.show_count,
      topShow:
        top && showUuid && sourceUuid
          ? {
              showUuid,
              sourceUuid,
              displayDate: top.show.display_date,
              venueName: top.show.imported_venue?.name ?? undefined,
              isOnThisDay: top.is_anniversary,
            }
          : null,
    });
  }

  artists.sort((a, b) => b.listeners - a.listeners);

  return {
    listeners: estimateListeners(summary.listened_seconds, summary.window_minutes),
    windowMinutes: summary.window_minutes,
    artists,
  };
}

/** "~324": whole people, never "~0" while someone is listening. */
export function formatListeners(listeners: number) {
  return `~${Math.max(1, Math.round(listeners)).toLocaleString()}`;
}
