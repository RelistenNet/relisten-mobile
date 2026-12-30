import { parseUuidTypedId } from './typed_uuid_id';
import type { SourceTrack } from '@/relisten/realm/models/source_track';

const shortIdPattern = /^[0123456789abcdefghjkmnpqrstvwxyz]{6}$/;
type Track = Pick<
  SourceTrack,
  'uuid' | 'slug' | 'shortId' | 'normalizedSlug' | 'upstreamSlug' | 'deletedAt'
>;
type Tape = { uuid: string; allSourceTracks(): Track[] };

export interface TrackLink {
  trackSlug?: string;
  tid?: string;
  source?: string;
}

// Keep the existing slug and tape for web readers until they accept ~short_id.
export function exactTrackPath(track: Pick<Track, 'slug' | 'shortId'>, source: string) {
  return track.slug && track.shortId && shortIdPattern.test(track.shortId)
    ? `${encodeURIComponent(track.slug)}?source=${source}&tid=${track.shortId}`
    : undefined;
}

/** Seconds from a link's `t`: "1h2m3s", "12m34s", or plain seconds. */
export function parseTimeParam(value = '') {
  const parts = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(value);
  if (!parts && !/^\d+(?:\.\d+)?$/.test(value)) return;
  const seconds = parts
    ? Number(parts[1] || 0) * 3600 + Number(parts[2] || 0) * 60 + Number(parts[3] || 0)
    : Number(value);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : undefined;
}

/**
 * A link's `t` for a position, in the form relisten.net writes ("12m34s").
 * Undefined under a second, where a link should just start the track.
 */
export function formatTimeParam(seconds: number): string | undefined {
  const total = Math.floor(seconds);
  if (!Number.isFinite(total) || total <= 0) return;
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${h ? `${h}h` : ''}${m ? `${m}m` : ''}${s ? `${s}s` : ''}`;
}

export function playbackOptions(trackUuid: string | undefined, autoplay: boolean, t?: string) {
  if (!trackUuid) return {};
  return autoplay
    ? { playTrackUuid: trackUuid, startSeconds: parseTimeParam(t) }
    : { focusTrackUuid: trackUuid };
}

interface Resolution {
  sourceUuid?: string;
  trackUuid?: string;
  needsRefresh: boolean;
}

// Tapes arrive in recording-picker order. A lower-priority cached match can
// be provisional when a previous column was absent from an older payload.
export function resolveTrackLink(
  tapes: Tape[],
  { trackSlug, tid, source }: TrackLink,
  sourceCount = tapes.length
): Resolution {
  const named = source !== undefined;
  if (named) {
    const typed = source.length === 26 ? `source_${source}` : source;
    const uuid = parseUuidTypedId(typed, 'source') ?? source.toLowerCase();
    tapes = tapes.filter((tape) => tape.uuid === uuid);
    if (!tapes.length) return { needsRefresh: true };
  }
  const fallback = { sourceUuid: named ? tapes[0].uuid : undefined };
  const [, suffix, extra] = trackSlug?.split('~') ?? [];
  const id = suffix ?? tid;
  if (id !== undefined) {
    if (extra !== undefined || !shortIdPattern.test(id) || (tid !== undefined && id !== tid)) {
      return { ...fallback, needsRefresh: false };
    }
    for (const tape of tapes) {
      const match = tape
        .allSourceTracks()
        .find((track) => !track.deletedAt && track.shortId === id);
      if (match) return { sourceUuid: tape.uuid, trackUuid: match.uuid, needsRefresh: false };
    }
    return { ...fallback, needsRefresh: true };
  }
  if (!trackSlug) return { ...fallback, needsRefresh: false };

  const columns = named
    ? (['slug', 'upstreamSlug', 'normalizedSlug'] as const)
    : (['normalizedSlug', 'slug', 'upstreamSlug'] as const);
  let needsRefresh = !named && tapes.length < sourceCount;
  for (const tape of tapes) {
    const tracks = tape.allSourceTracks().filter((track) => !track.deletedAt);
    if (!tracks.length) needsRefresh = true;
    for (const column of columns) {
      for (const track of tracks) {
        if (track[column] === trackSlug) {
          return { sourceUuid: tape.uuid, trackUuid: track.uuid, needsRefresh };
        }
        if (!track[column]) needsRefresh = true;
      }
    }
  }
  return { ...fallback, needsRefresh: true };
}
