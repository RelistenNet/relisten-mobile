import { venueNameOn } from '@/relisten/components/venue_presenters';
import Realm from 'realm';
import type { VenueNamePeriodResource } from '@/relisten/api/catalog/resources';
import { visibleHistory } from '@/relisten/history/visible_history';
import {
  CatalogRedirect,
  type NormalizedSong,
  type NormalizedVenue,
} from '@/relisten/realm/models/catalog';
import type { PlaybackHistoryEntry } from '@/relisten/realm/models/history/playback_history_entry';
import type { RewindPart, RewindPlay } from '@/relisten/rewind/rewind_play';
import { rewindYearRange } from '@/relisten/rewind/rewind_year';

const CHUNK_SIZE = 300;
const MAX_REDIRECT_HOPS = 8;

/** History was cleared (or the realm closed) while a run was reading it. */
export class RewindRunDiscarded extends Error {
  constructor() {
    super('Listening history changed while Rewind was reading it.');
    this.name = 'RewindRunDiscarded';
  }
}

/**
 * Copies the year's visible plays, up to `cutoff`, out of a Realm snapshot
 * into plain `RewindPlay`s, a few hundred at a time with a yield to the UI
 * between chunks. The run is fixed to the year, the device's current time
 * zone and the cutoff. If history is cleared mid-run, the snapshot's slots
 * turn null and the run throws `RewindRunDiscarded` rather than publish a
 * partial year.
 *
 * Songs and venues are grouped by their canonical ID as the catalog resolves
 * it now: a cached link to a song or venue that was since merged follows the
 * stored redirect to its target.
 */
export async function readRewindPlays(
  realm: Realm,
  options: { owner: string | null; year: number; cutoff: Date; isCancelled?: () => boolean }
): Promise<RewindPlay[]> {
  const { start, end } = rewindYearRange(options.year);
  const until = options.cutoff < end ? options.cutoff : end;
  const entries = visibleHistory(realm, options.owner)
    .filtered('playbackStartedAt >= $0 AND playbackStartedAt < $1', start, until)
    .sorted('playbackStartedAt')
    .snapshot();

  const canonical = new CanonicalCatalog(realm);
  const plays: RewindPlay[] = [];
  for (let offset = 0; offset < entries.length; offset += CHUNK_SIZE) {
    if (options.isCancelled?.()) {
      throw new RewindRunDiscarded();
    }

    const chunkEnd = Math.min(offset + CHUNK_SIZE, entries.length);
    for (let index = offset; index < chunkEnd; index++) {
      if (realm.isClosed) {
        throw new RewindRunDiscarded();
      }
      const entry = entries[index] as PlaybackHistoryEntry | null;
      if (!entry || !entry.isValid()) {
        throw new RewindRunDiscarded();
      }
      const play = toRewindPlay(entry, canonical);
      if (play) {
        plays.push(play);
      }
    }

    await yieldToUi();
  }

  return plays;
}

function toRewindPlay(entry: PlaybackHistoryEntry, canonical: CanonicalCatalog): RewindPlay | null {
  const { artist, show, source, sourceTrack: track } = entry;
  if (!artist || !show || !source || !track) {
    return null;
  }

  const durationSeconds =
    entry.catalogDurationMs != null
      ? entry.catalogDurationMs / 1000
      : (track.duration ?? undefined);
  const parts: RewindPart[] = [...(track.normalization?.parts ?? [])].map((part) => {
    const song = part.song ? canonical.song(part.song) : undefined;
    return {
      ordinal: part.ordinal,
      songId: song?.id,
      songName: song?.name,
    };
  });

  return {
    playedAt: entry.playbackStartedAt,
    isSonos: entry.routeAtQualification === 'sonos',
    artist: { uuid: artist.uuid, name: artist.name },
    show: { uuid: show.uuid, displayDate: show.displayDate },
    source: { uuid: source.uuid, isSoundboard: source.isSoundboard },
    track: { uuid: track.uuid, title: track.title, durationSeconds },
    venue: venueFor(show, canonical),
    normalized: Boolean(track.normalization),
    parts,
  };
}

function venueFor(show: PlaybackHistoryEntry['show'], canonical: CanonicalCatalog) {
  const normalized = show.artistVenue?.venue;
  if (normalized) {
    const venue = canonical.venue(normalized);
    if (venue.name) {
      return {
        key: venue.id,
        name: venueNameOn(show.displayDate, venue.name, venue.namePeriods),
        canonicalName: venue.name,
        location: placeName(normalized),
      };
    }
  }
  if (show.venue?.name) {
    return {
      key: show.venue.uuid,
      name: show.venue.name,
      location: show.venue.location?.trim() || undefined,
    };
  }
  return undefined;
}

/** "Ithaca, NY" or "London, United Kingdom"; whatever parts the catalog has. */
function placeName(venue: { city?: string; region?: string; country?: string }) {
  const parts = [venue.city, venue.region ?? venue.country].filter(Boolean);
  return parts.length > 0 ? parts.join(', ') : undefined;
}

type CanonicalItem = {
  id: string;
  name: string;
  namePeriods?: VenueNamePeriodResource[];
};

/** Follows stored catalog redirects to the song or venue the catalog uses now. */
class CanonicalCatalog {
  private readonly songs = new Map<string, CanonicalItem>();
  private readonly venues = new Map<string, CanonicalItem>();

  constructor(private readonly realm: Realm) {}

  song(song: NormalizedSong) {
    return this.lookup(this.songs, 'NormalizedSong', song);
  }

  venue(venue: NormalizedVenue) {
    return this.lookup(this.venues, 'NormalizedVenue', venue);
  }

  private lookup(
    cache: Map<string, CanonicalItem>,
    modelName: 'NormalizedSong' | 'NormalizedVenue',
    cached: NormalizedSong | NormalizedVenue
  ) {
    const hit = cache.get(cached.id);
    if (hit) {
      return hit;
    }
    const targetId = this.redirectTarget(cached.id);
    const target =
      targetId === cached.id
        ? cached
        : this.realm.objectForPrimaryKey<NormalizedSong | NormalizedVenue>(modelName, targetId);
    const resolved = target ?? cached;
    const result: CanonicalItem = { id: targetId, name: resolved.name };
    if ('namePeriods' in resolved) {
      result.namePeriods = resolved.namePeriods.map(({ name, valid_from, valid_to }) => ({
        name,
        valid_from,
        valid_to,
      }));
    }
    cache.set(cached.id, result);
    return result;
  }

  private redirectTarget(id: string) {
    let current = id;
    for (let hop = 0; hop < MAX_REDIRECT_HOPS; hop++) {
      const redirect = this.realm.objectForPrimaryKey(CatalogRedirect, current);
      if (!redirect || redirect.targetId === current) {
        return current;
      }
      current = redirect.targetId;
    }
    return current;
  }
}

function yieldToUi() {
  return new Promise<void>((resolve) => setTimeout(resolve, 0));
}
