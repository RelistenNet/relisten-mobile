import { decodeUuidCatalogId, encodeUuidCatalogId, retainShortCatalogId } from './identity';
import type {
  PopularityResource,
  ShowSummaryResource,
  SongId,
  SourceId,
  SourceStatisticsResource,
  TourId,
  TrackResource,
  VenueId,
  ArtistVenueId,
  ImportedVenueId,
} from './resources';
import { CatalogProtocolError, type CatalogTransport } from './transport';

export interface Bounds {
  min?: number;
  max?: number;
}

export interface SongRule {
  key: string;
  song_id: SongId;
  set?: { number: number } | { encore: true };
  occurrences?: Bounds;
  duration?: {
    measure: 'longest' | 'total';
    min_seconds?: number;
    max_seconds?: number;
  };
  position?: 'opener' | 'closer';
  segued_from?: SongId;
  segued_into?: SongId;
}

export type FinderSort = { direction?: 'asc' | 'desc' } & (
  | {
      by:
        | 'date'
        | 'venue'
        | 'duration'
        | 'tapes'
        | 'rating'
        | 'review_count'
        | 'plays_1y'
        | 'plays_30d'
        | 'trending'
        | 'jam_count'
        | 'random';
      key?: never;
    }
  | {
      by:
        | 'occurrence_count'
        | 'longest_seconds'
        | 'total_seconds'
        | 'song_plays_1y'
        | 'song_plays_30d';
      key: string;
    }
);

export interface FinderQuery {
  songs?: SongRule[];
  exclude_song_ids?: SongId[];
  long_jams?: { min_songs: number; min_seconds: number };
  years?: Bounds;
  date_from?: string;
  date_to?: string;
  month?: number;
  q?: string;
  city?: string;
  region?: string;
  country?: string;
  venue_id?: VenueId | ArtistVenueId | ImportedVenueId;
  tour_id?: TourId;
  soundboard_only?: boolean;
  sort?: FinderSort;
  seed?: string;
}

export interface Occurrence {
  set: { name: string; number: number | null; is_encore: boolean };
  track: Pick<TrackResource, 'id' | 'title' | 'track_position' | 'duration'>;
  shared_file: boolean;
  selected_by_default: boolean;
  is_longest: boolean;
}

export interface MatchedSong {
  key: string;
  song_id: SongId;
  name: string;
  occurrence_count: SourceStatisticsResource | null;
  longest_seconds: SourceStatisticsResource | null;
  total_seconds: SourceStatisticsResource | null;
  popularity: PopularityResource | null;
  occurrences: Occurrence[];
}

export interface FinderItem {
  show: ShowSummaryResource;
  recommended: { source_id: SourceId } | null;
  unavailable_reason: 'no_tape_meets_all_bounds' | 'no_playable_file' | null;
  matched_songs: MatchedSong[];
}

export interface FinderPage {
  items: FinderItem[];
  total: number;
  years: { year: number; count: number }[];
  next_cursor: string | null;
}

export async function searchShows(
  transport: CatalogTransport,
  artistUuid: string,
  query: FinderQuery,
  signal: AbortSignal,
  cursor?: string,
  limit = 25
) {
  const artist = encodeUuidCatalogId(artistUuid, 'artist');
  const page = await transport.requestJson<FinderPage>(
    `/artists/${artist}/shows/search`,
    { ...query, limit, cursor },
    signal
  );
  if (
    !Array.isArray(page.items) ||
    !Number.isInteger(page.total) ||
    !Array.isArray(page.years) ||
    (page.next_cursor !== null &&
      (!page.next_cursor || typeof page.next_cursor !== 'string' || page.next_cursor === cursor))
  ) {
    throw new CatalogProtocolError('Invalid Show Finder page');
  }
  // Realm validates the show summaries. Check the search-only references before any write.
  for (const item of page.items) {
    if (item.show.artist_id !== artist || !Array.isArray(item.matched_songs)) {
      throw new CatalogProtocolError('Unexpected Show Finder result');
    }
    decodeUuidCatalogId(item.show.id, 'show');
    if (item.recommended) decodeUuidCatalogId(item.recommended.source_id, 'source');
    for (const song of item.matched_songs) {
      retainShortCatalogId(song.song_id, 'song');
      if (!Array.isArray(song.occurrences) || (!item.recommended && song.occurrences.length)) {
        throw new CatalogProtocolError('Missing recording for matched files');
      }
      for (const file of song.occurrences) {
        decodeUuidCatalogId(file.track.id, 'track');
        if (
          !file.set ||
          typeof file.track.title !== 'string' ||
          !Number.isInteger(file.track.track_position) ||
          typeof file.selected_by_default !== 'boolean' ||
          typeof file.is_longest !== 'boolean'
        ) {
          throw new CatalogProtocolError('Invalid matched file');
        }
      }
    }
  }
  return page;
}
