import { showVenueName, showVenueLocation } from '@/relisten/components/venue_presenters';
import type {
  LiveSummaryResource,
  LiveSummaryShowResource,
} from '@/relisten/api/catalog/resources';
import { parseUuidTypedId } from '@/relisten/util/typed_uuid_id';

/** A show people are listening to now. */
export interface LiveShow<TArtist> {
  artist: TArtist;
  showUuid: string;
  sourceUuid: string;
  displayDate: string;
  venueName?: string;
  venueLocation?: string;
  /** Estimated people on this show now. */
  listeners: number;
  /** The track someone started most recently; `sourceUuid` is its recording. */
  nowPlaying?: { title: string; trackUuid: string };
  /** Plays now against the show's usual rate; 6.6 means 6.6× usual. */
  timesUsual: number;
}

export interface LiveArtist<TArtist> {
  artist: TArtist;
  /** Estimated people on any of this artist's shows. */
  listeners: number;
  /**
   * This artist's busiest shows, most listeners first. Empty when none made
   * the server's 50-show list, which fills with the busiest artists' shows.
   */
  shows: LiveShow<TArtist>[];
}

export interface LiveListeners<TArtist> {
  listeners: number;
  /**
   * Shows with a play in the window, summed over the artists in the response.
   * Artists beyond the response's 50 aren't counted, so it can run a little low.
   */
  showCount: number;
  /** The busiest shows across every artist, most listeners first. */
  shows: LiveShow<TArtist>[];
  /** Artists by listeners, each with its shows. */
  artists: LiveArtist<TArtist>[];
  deepCuts: LiveShow<TArtist>[];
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
 * Maps the summary onto artists the app knows. Entries for artists missing
 * from `artistByUuid`, or with a malformed ID, are dropped rather than failing
 * the section: IDs are parsed, not decoded.
 */
export function summarizeLiveListeners<TArtist>(
  summary: LiveSummaryResource,
  artistByUuid: ReadonlyMap<string, TArtist>
): LiveListeners<TArtist> {
  const toShow = (entry: LiveSummaryShowResource) =>
    liveShow(entry, summary.window_minutes, artistByUuid);
  const shows = summary.shows.map(toShow).filter(isPresent);
  shows.sort((a, b) => b.listeners - a.listeners);

  const showsByArtist = new Map<TArtist, LiveShow<TArtist>[]>();
  for (const show of shows) {
    showsByArtist.set(show.artist, [...(showsByArtist.get(show.artist) ?? []), show]);
  }

  const artists: LiveArtist<TArtist>[] = [];
  for (const entry of summary.artists) {
    const artistUuid = parseUuidTypedId(entry.artist_id, 'artist');
    const artist = artistUuid ? artistByUuid.get(artistUuid) : undefined;

    if (artist) {
      artists.push({
        artist,
        listeners: estimateListeners(entry.listened_seconds, summary.window_minutes),
        shows: showsByArtist.get(artist) ?? [],
      });
    }
  }

  // The server ranks by plays; ordering by the estimate keeps the order
  // consistent with the numbers shown.
  artists.sort((a, b) => b.listeners - a.listeners);

  return {
    listeners: estimateListeners(summary.listened_seconds, summary.window_minutes),
    showCount: summary.artists.reduce((count, entry) => count + entry.show_count, 0),
    shows,
    artists,
    // Furthest above its usual rate first: that's what makes a deep cut notable.
    deepCuts: summary.deep_cuts
      .map(toShow)
      .filter(isPresent)
      .sort((a, b) => b.timesUsual - a.timesUsual),
  };
}

/**
 * The server's AnniversarySurpriseMultiplier (LiveSummaryRanking.cs). It damps
 * an anniversary show's `surprise` for ranking; the card shows the real rate.
 */
const ANNIVERSARY_SURPRISE_MULTIPLIER = 0.25;

function liveShow<TArtist>(
  entry: LiveSummaryShowResource,
  windowMinutes: number,
  artistByUuid: ReadonlyMap<string, TArtist>
): LiveShow<TArtist> | undefined {
  const artistUuid = parseUuidTypedId(entry.show.artist_id, 'artist');
  const artist = artistUuid ? artistByUuid.get(artistUuid) : undefined;
  const showUuid = parseUuidTypedId(entry.show.id, 'show');
  const track = entry.latest_play?.track;
  const trackUuid = track ? parseUuidTypedId(track.id, 'track') : null;
  const trackSourceUuid = track ? parseUuidTypedId(track.source_id, 'source') : null;
  // `source` is the show's most-played recording in the window, but the
  // latest play can be on another one. The card opens the recording that
  // track is on, so the track it names is the one the listener lands on.
  const sourceUuid =
    trackUuid && trackSourceUuid ? trackSourceUuid : parseUuidTypedId(entry.source.id, 'source');

  if (!artist || !showUuid || !sourceUuid) {
    return undefined;
  }

  return {
    artist,
    showUuid,
    sourceUuid,
    displayDate: entry.show.display_date,
    venueName: showVenueName(entry.show),
    venueLocation: showVenueLocation(entry.show) || undefined,
    listeners: estimateListeners(entry.listened_seconds, windowMinutes),
    nowPlaying:
      track && trackUuid && trackSourceUuid ? { title: track.title, trackUuid } : undefined,
    timesUsual: entry.is_anniversary
      ? entry.surprise / ANNIVERSARY_SURPRISE_MULTIPLIER
      : entry.surprise,
  };
}

/**
 * Keeps each artist's first `maxPerArtist` shows, in order, so a tray that
 * mixes artists isn't filled by the one band most people are on.
 */
export function capPerArtist<TArtist>(
  shows: ReadonlyArray<LiveShow<TArtist>>,
  maxPerArtist: number
) {
  const keptPerArtist = new Map<TArtist, number>();

  return shows.filter((show) => {
    const kept = keptPerArtist.get(show.artist) ?? 0;
    keptPerArtist.set(show.artist, kept + 1);
    return kept < maxPerArtist;
  });
}

function isPresent<T>(value: T | undefined): value is T {
  return value !== undefined;
}

/** "~324": whole people, never "~0" while someone is listening. */
export function formatListeners(listeners: number) {
  return `~${Math.max(1, Math.round(listeners)).toLocaleString()}`;
}

/** What VoiceOver reads for a listener count: "about 324 listening", not "tilde 324". */
export function spokenListeners(listeners: number) {
  return `about ${Math.max(1, Math.round(listeners)).toLocaleString()} listening`;
}

/** "~416 shows", approximate like the listener count it sits beside. */
export function formatShowCount(showCount: number) {
  return `~${showCount.toLocaleString()} ${showCount === 1 ? 'show' : 'shows'}`;
}

/** "6.6× usual", one decimal below 10, whole numbers above. */
export function formatTimesUsual(timesUsual: number) {
  const tenths = Math.round(timesUsual * 10) / 10;
  const value = tenths < 10 ? tenths.toFixed(1) : Math.round(tenths).toString();
  return `${value}× usual`;
}
