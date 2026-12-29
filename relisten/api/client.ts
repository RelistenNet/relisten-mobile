import { Platform } from 'react-native';
import { encodeUuidCatalogId } from './catalog/identity';
import type { CatalogReferenceRequest, CatalogResolveResponse } from './catalog/resolve';
import { searchShows, type FinderQuery } from './catalog/show_finder';
import { CatalogTransport } from './catalog/transport';
import type {
  ArtistResource,
  CollectionResource,
  CollectionArtist,
  CollectionYear,
  ArtistSongEntryResource,
  ArtistVenueEntryResource,
  ArtistVenueWithShowsResource,
  ImportedSongWithShowsResource,
  ImportedVenueWithShowsResource,
  LiveSummaryResource,
  ShowResource,
  ShowSummaryResource,
  SongWithShowsResource,
  SongWithTracksResource,
  SourceResource,
  SourceReviewResource,
  SourceTextFileResource,
  TourResource,
  TourWithShowsResource,
  TrackResource,
  VenueResource,
  VenueWithShowsResource,
  YearResource,
  YearWithShowsResource,
} from './catalog/resources';

export enum RelistenApiResponseType {
  Offline,
  OnlineRequestCompleted = 3,
}

/** How much of the live summary to fetch; see `liveSummary`. */
export type LiveSummaryDetail = 'preview' | 'full';

export interface RelistenApiResponse<T> {
  type: RelistenApiResponseType;
  data?: T;
  error?: RelistenApiClientError;
  superseded?: boolean;
}

/** A manual refresh supersedes an older request for the same resource. */
export interface RelistenApiRequestOptions {
  force?: boolean;
}

export interface RelistenApiClientError {
  error?: Error;
  httpError?: { status: number; url: string };
  message?: string;
}

export function errorDisplayString(err?: RelistenApiClientError): string {
  if (!err) {
    return 'Unknown (missing) error';
  }

  if (err.message) {
    return err.message;
  }

  if (err.httpError) {
    return `${err.httpError.status} ${err.httpError.url}`;
  }

  return 'Unknown error';
}

/** Owns HTTP requests and deduplication. Repositories own persisted catalog data. */
export class RelistenApiClient {
  private readonly transport: CatalogTransport;
  private readonly requests = new Map<
    string,
    {
      promise?: Promise<RelistenApiResponse<unknown>>;
      superseded: boolean;
    }
  >();

  constructor(options: { transport?: CatalogTransport } = {}) {
    this.transport = options.transport ?? new CatalogTransport();
  }

  /** Complete shared list; repositories filter automatically created visibility locally. */
  artists(options?: RelistenApiRequestOptions) {
    return this.get<ArtistResource[]>('/artists?include_autocreated=true', options);
  }

  years(artistUuid: string, options?: RelistenApiRequestOptions) {
    return this.get<YearResource[]>(`${this.artistPath(artistUuid)}/years`, options);
  }

  year(artistUuid: string, yearUuid: string, options?: RelistenApiRequestOptions) {
    return this.get<YearWithShowsResource>(
      `${this.artistPath(artistUuid)}/years/${encodeUuidCatalogId(yearUuid, 'year')}`,
      options
    );
  }

  searchShows(artistUuid: string, query: FinderQuery, signal: AbortSignal, cursor?: string) {
    return searchShows(this.transport, artistUuid, query, signal, cursor);
  }

  // Even a one-show page includes the histogram for the entire search.
  async previewShowYears(artistUuid: string, query: FinderQuery, signal: AbortSignal) {
    const page = await searchShows(this.transport, artistUuid, query, signal, undefined, 1);
    return page.years;
  }

  showWithSources(showUuid: string, options?: RelistenApiRequestOptions) {
    return this.get<ShowResource>(`/shows/${encodeUuidCatalogId(showUuid, 'show')}`, options);
  }

  source(sourceUuid: string, options?: RelistenApiRequestOptions) {
    return this.get<SourceResource>(
      `/sources/${encodeUuidCatalogId(sourceUuid, 'source')}`,
      options
    );
  }

  track(trackUuid: string, options?: RelistenApiRequestOptions) {
    return this.get<TrackResource>(
      `/source-tracks/${encodeUuidCatalogId(trackUuid, 'track')}`,
      options
    );
  }

  allVenues(options?: RelistenApiRequestOptions) {
    return this.get<VenueResource[]>('/venues', options);
  }

  venues(artistUuid: string, options?: RelistenApiRequestOptions) {
    return this.get<ArtistVenueEntryResource[]>(`${this.artistPath(artistUuid)}/venues`, options);
  }

  artistVenue(artistUuid: string, venueId: string, options?: RelistenApiRequestOptions) {
    return this.get<ArtistVenueWithShowsResource>(
      `${this.artistPath(artistUuid)}/venues/${venueId}`,
      options
    );
  }

  importedVenue(venueUuid: string, options?: RelistenApiRequestOptions) {
    return this.get<ImportedVenueWithShowsResource>(
      `/imported-venues/${encodeUuidCatalogId(venueUuid, 'imported_venue')}`,
      options
    );
  }

  venue(venueId: string, options?: RelistenApiRequestOptions) {
    return this.get<VenueWithShowsResource>(`/venues/${venueId}`, options);
  }

  songs(artistUuid: string, options?: RelistenApiRequestOptions) {
    return this.get<ArtistSongEntryResource[]>(`${this.artistPath(artistUuid)}/songs`, options);
  }

  song(songId: string, options?: RelistenApiRequestOptions) {
    return this.get<SongWithShowsResource>(`/songs/${songId}`, options);
  }

  songTracks(songId: string, options?: RelistenApiRequestOptions) {
    return this.get<SongWithTracksResource>(`/songs/${songId}/tracks`, options);
  }

  importedSong(songUuid: string, options?: RelistenApiRequestOptions) {
    return this.get<ImportedSongWithShowsResource>(
      `/imported-songs/${encodeUuidCatalogId(songUuid, 'imported_song')}`,
      options
    );
  }

  collections(options?: RelistenApiRequestOptions) {
    return this.get<CollectionResource[]>('/collections', options);
  }

  collectionBySlug(slug: string, options?: RelistenApiRequestOptions) {
    return this.get<CollectionResource>(
      `/collections/by-slug/${encodeURIComponent(slug)}`,
      options
    );
  }

  private collectionPath(uuid: string) {
    return `/collections/${encodeUuidCatalogId(uuid, 'collection')}`;
  }

  collection(uuid: string, options?: RelistenApiRequestOptions) {
    return this.get<CollectionResource>(this.collectionPath(uuid), options);
  }

  collectionArtists(uuid: string, options?: RelistenApiRequestOptions) {
    return this.get<CollectionArtist[]>(`${this.collectionPath(uuid)}/artists`, options);
  }

  collectionYears(uuid: string, options?: RelistenApiRequestOptions) {
    return this.get<CollectionYear[]>(`${this.collectionPath(uuid)}/years`, options);
  }

  collectionShows(uuid: string, year: number, options?: RelistenApiRequestOptions) {
    return this.get<ShowSummaryResource[]>(`${this.collectionPath(uuid)}/years/${year}`, options);
  }

  tours(artistUuid: string, options?: RelistenApiRequestOptions) {
    return this.get<TourResource[]>(`${this.artistPath(artistUuid)}/tours`, options);
  }

  tour(tourUuid: string, options?: RelistenApiRequestOptions) {
    return this.get<TourWithShowsResource>(
      `/tours/${encodeUuidCatalogId(tourUuid, 'tour')}`,
      options
    );
  }

  sourceTextFiles(sourceUuid: string, options?: RelistenApiRequestOptions) {
    return this.get<SourceTextFileResource[]>(
      `/sources/${encodeUuidCatalogId(sourceUuid, 'source')}/text-files`,
      options
    );
  }

  sourceReviews(sourceUuid: string, options?: RelistenApiRequestOptions) {
    return this.get<SourceReviewResource[]>(
      `/sources/${encodeUuidCatalogId(sourceUuid, 'source')}/reviews`,
      options
    );
  }

  showWithSourcesOnDate(artistUuid: string, date: string) {
    return this.get<ShowResource>(
      `${this.artistPath(artistUuid)}/shows/by-date/${encodeURIComponent(date)}`
    );
  }

  randomShow(artistUuid: string) {
    return this.request<ShowResource>(`${this.artistPath(artistUuid)}/shows/random`);
  }

  /** Every show by the artist; meant for artists small enough for the compact page. */
  artistShows(artistUuid: string, options?: RelistenApiRequestOptions) {
    return this.get<ShowSummaryResource[]>(`${this.artistPath(artistUuid)}/shows`, options);
  }

  topShow(artistUuid: string, options?: RelistenApiRequestOptions) {
    return this.get<ShowSummaryResource[]>(`${this.artistPath(artistUuid)}/shows/top`, options);
  }

  recentPerformedShows(artistUuid: string, options?: RelistenApiRequestOptions) {
    return this.get<ShowSummaryResource[]>(
      `${this.artistPath(artistUuid)}/shows/recently-performed`,
      options
    );
  }

  recentlyAddedShows(artistUuid: string, options?: RelistenApiRequestOptions) {
    return this.get<ShowSummaryResource[]>(
      `${this.artistPath(artistUuid)}/shows/recently-added?limit=200&sort_by=created_at`,
      options
    );
  }

  recentUpdatedShows(artistUuid: string, options?: RelistenApiRequestOptions) {
    return this.get<ShowSummaryResource[]>(
      `${this.artistPath(artistUuid)}/shows/recently-updated`,
      options
    );
  }

  showsByMomentum(artistUuids: string[], options?: RelistenApiRequestOptions) {
    const params = new URLSearchParams();
    for (const uuid of artistUuids) {
      params.append('artist_ids', encodeUuidCatalogId(uuid, 'artist'));
    }
    return this.get<ShowSummaryResource[]>(`/shows/momentum?${params}`, options);
  }

  todayShows(date = new Date(), options?: RelistenApiRequestOptions) {
    return this.get<ShowSummaryResource[]>(
      `/shows/on-date?month=${date.getMonth() + 1}&day=${date.getDate()}`,
      options
    );
  }

  recordPlayback(trackUuid: string) {
    return this.request<{
      sequence: number;
      played_at: string;
      track_id: string;
      app_type: string;
    }>('/live/play', {
      track_id: encodeUuidCatalogId(trackUuid, 'track'),
      app_type: Platform.OS,
    });
  }

  /**
   * Listening over the last 15 minutes. `full` is the Live screen: up to 50
   * artists and the 50 busiest shows, at most 10 per artist. `preview` is
   * Explore's trays: the total, 20 shows at most 4 per artist, and the deep
   * cuts. Explore polls it every minute, and it is about a third the size.
   */
  liveSummary(monthDay: string, detail: LiveSummaryDetail) {
    const limits =
      detail === 'full'
        ? { artists_limit: '50', shows_limit: '50', max_per_artist: '10' }
        : { artists_limit: '1', shows_limit: '20', max_per_artist: '4' };
    const params = new URLSearchParams({
      minutes: '15',
      sort: 'plays',
      ...limits,
      month_day: monthDay,
    });
    return this.request<LiveSummaryResource>(`/live/summary?${params}`);
  }

  resolveCatalogReferences(references: CatalogReferenceRequest[]) {
    return this.request<CatalogResolveResponse>('/catalog/resolve', { references });
  }

  private artistPath(uuid: string) {
    return `/artists/${encodeUuidCatalogId(uuid, 'artist')}`;
  }

  private async get<T>(
    path: string,
    options?: RelistenApiRequestOptions
  ): Promise<RelistenApiResponse<T>> {
    const existing = this.requests.get(path);
    if (existing?.promise && !options?.force) {
      return existing.promise as Promise<RelistenApiResponse<T>>;
    }
    if (existing) existing.superseded = true;
    const request = { superseded: false, promise: this.fetch<T>(path, options?.force) };
    this.requests.set(path, request);
    try {
      const response = await request.promise;
      Object.defineProperty(response, 'superseded', { get: () => request.superseded });
      return response;
    } finally {
      // Keep only the latest token: a caller may still be preparing parents
      // before applying this body. No completed promise or body is retained.
      const latest = this.requests.get(path);
      if (latest === request) latest.promise = undefined;
    }
  }

  private async fetch<T>(path: string, force?: boolean): Promise<RelistenApiResponse<T>> {
    try {
      const data = await this.transport.getJson<T>(path, force);
      return { type: RelistenApiResponseType.OnlineRequestCompleted, data };
    } catch (error) {
      return this.failure(error);
    }
  }

  private async request<T>(path: string, body?: object): Promise<RelistenApiResponse<T>> {
    try {
      return {
        type: RelistenApiResponseType.OnlineRequestCompleted,
        data: await this.transport.requestJson<T>(path, body),
      };
    } catch (error) {
      return this.failure(error);
    }
  }

  private failure(error: unknown) {
    const cause = error instanceof Error ? error : new Error(String(error));
    return {
      type: RelistenApiResponseType.Offline,
      error: { error: cause, message: cause.message },
    };
  }
}
