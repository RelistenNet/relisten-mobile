import { parseTimeParam } from '@/relisten/util/track_link';
import { isPublicCode } from './sharing_wire';

const SHARED_PLAYLIST_PATH = /^\/playlists\/([^/?#]+)\/?$/;
const ENTRY_PREFIX = 'playlist_entry_';
const ENTRY_BODY = /^[0-9a-z]{26}$/;

/** A moment in a playlist: an entry, and a time in its track's file. */
export interface PlaylistMoment {
  entry: string;
  /** As the link wrote it ("12m34s"); absent to start the entry's clip. */
  t?: string;
}

/**
 * Links to a moment in a public playlist, the same `t` that track links use:
 * `relisten.net/playlists/<code>?entry=<entry id>&t=12m34s`. The entry goes
 * without its `playlist_entry_` prefix, as relisten.net writes it, which keeps
 * a QR code small. The time is in the track's file, like a guide's timestamp
 * links, not from a clip's start.
 */
export function playlistMomentUrl(publicCode: string, moment: PlaylistMoment) {
  const query = new URLSearchParams({ entry: moment.entry.replace(ENTRY_PREFIX, '') });
  if (moment.t) {
    query.set('t', moment.t);
  }
  return `https://relisten.net/playlists/${publicCode}?${query}`;
}

/**
 * The moment a link names, or undefined when it names none or a malformed one.
 * The entry may come with or without its `playlist_entry_` prefix.
 */
export function playlistMoment(params: {
  entry?: string | string[];
  t?: string | string[];
}): PlaylistMoment | undefined {
  const raw = typeof params.entry === 'string' ? params.entry : undefined;
  const body = raw?.startsWith(ENTRY_PREFIX) ? raw.slice(ENTRY_PREFIX.length) : raw;
  if (!body || !ENTRY_BODY.test(body)) {
    return undefined;
  }
  const entry = ENTRY_PREFIX + body;
  const t = typeof params.t === 'string' && parseTimeParam(params.t) ? params.t : undefined;
  return t ? { entry, t } : { entry };
}

/**
 * Where a `relisten.net/playlists/<code>` link opens in the app, or null for
 * any other link. The system hands over either the full URL or just its path.
 * A moment in the link travels with it; other query parameters don't.
 */
export function sharedPlaylistRoute(link: string): string | null {
  const url = urlOf(link);
  const code = url?.pathname.match(SHARED_PLAYLIST_PATH)?.[1]?.toLowerCase();
  if (!url || !code || !isPublicCode(code)) {
    return null;
  }
  const route = `/relisten/tabs/(myLibrary)/playlists/shared/${code}`;
  const moment = playlistMoment({
    entry: url.searchParams.get('entry') ?? undefined,
    t: url.searchParams.get('t') ?? undefined,
  });
  if (!moment) {
    return route;
  }
  return `${route}?${new URLSearchParams({ ...moment, entry: moment.entry.replace(ENTRY_PREFIX, '') })}`;
}

function urlOf(link: string): URL | null {
  try {
    if (link.startsWith('/')) {
      return new URL(link, 'https://relisten.net');
    }
    const url = new URL(link);
    return url.hostname === 'relisten.net' || url.hostname === 'www.relisten.net' ? url : null;
  } catch {
    return null;
  }
}
