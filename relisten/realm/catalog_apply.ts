import { validFootnotes } from '@/relisten/util/track_title';
import { catalogPopularitySnapshot } from './models/popularity';
import { applyCatalogRedirect } from './catalog_identity';
import { ArtistFeature, hasArtistFeature } from '@/relisten/api/catalog/artist_features';
/**
 * Maps catalog resources inside the repository's Realm write transaction. Complete
 * owners replace their child lists; shallow parents preserve omitted children.
 * Stored membership is independent of HTTP requests and their validators.
 */
import type { CatalogResolveResponse } from '@/relisten/api/catalog/resolve';
import Realm from 'realm';

import {
  decodeUuidCatalogId,
  encodeUuidCatalogId,
  retainShortCatalogId,
} from '@/relisten/api/catalog/identity';
import type {
  ArtistResource,
  ArtistSongEntryResource,
  ArtistVenueEntryResource,
  ArtistVenueResource,
  ArtistVenueWithShowsResource,
  ImportedSongResource,
  ImportedSongWithShowsResource,
  ImportedVenueResource,
  ImportedVenueWithShowsResource,
  ShowResource,
  ShowSummaryResource,
  SongDetailResource,
  SongResource,
  SongWithShowsResource,
  SongWithTracksResource,
  SourceResource,
  SourceSetResource,
  TourResource,
  TourWithShowsResource,
  TrackNormalizationResource,
  TrackResource,
  VenueResource,
  VenueWithShowsResource,
  YearResource,
  YearWithShowsResource,
} from '@/relisten/api/catalog/resources';
import { Artist, type Features } from '@/relisten/realm/models/artist';
import { Show } from '@/relisten/realm/models/show';
import { Song } from '@/relisten/realm/models/song';
import { Source } from '@/relisten/realm/models/source';
import { SourceSet } from '@/relisten/realm/models/source_set';
import { SourceTrack } from '@/relisten/realm/models/source_track';
import { Tour } from '@/relisten/realm/models/tour';
import {
  ArtistVenue,
  NormalizedSong,
  NormalizedVenue,
  SourceRecording,
} from '@/relisten/realm/models/catalog';
import { Venue } from '@/relisten/realm/models/venue';
import { Year } from '@/relisten/realm/models/year';

export class CatalogApplyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CatalogApplyError';
  }
}

function requiredDate(value: string, field: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new CatalogApplyError(`Invalid ${field} date: ${value}`);
  }
  return date;
}

function optionalDate(value: string | null, field: string) {
  return value === null ? null : requiredDate(value, field);
}

function requireObject<T extends object>(
  realm: Realm,
  type: { schema: Realm.ObjectSchema; prototype: T },
  primaryKey: string,
  description: string
): T {
  const object = realm.objectForPrimaryKey(
    type.schema.name,
    primaryKey as never
  ) as unknown as T | null;
  if (!object) {
    throw new CatalogApplyError(`Missing ${description} ${primaryKey}.`);
  }
  return object as T;
}

function requireMatchingArtist(
  resourceArtistUuid: string,
  expectedArtistUuid: string,
  description: string
) {
  if (resourceArtistUuid !== expectedArtistUuid) {
    throw new CatalogApplyError(`${description} has an inconsistent artist parent.`);
  }
}

function requireUniqueIds(ids: string[], description: string) {
  if (new Set(ids).size !== ids.length) {
    throw new CatalogApplyError(`${description} contains duplicate identities.`);
  }
}

function reconcileExactMembership<T extends { uuid: string }>(
  existingRows: Iterable<T & { deletedAt?: Date }>,
  returnedRows: readonly T[],
  description: string,
  tombstoneAt: Date
) {
  const returnedIds = returnedRows.map((row) => row.uuid);
  requireUniqueIds(returnedIds, description);
  const returnedIdSet = new Set(returnedIds);
  for (const row of existingRows) {
    if (!returnedIdSet.has(row.uuid) && row.deletedAt == null) {
      row.deletedAt = tombstoneAt;
    }
  }
  return returnedIds;
}

function removeTrackFromSet(sourceSet: SourceSet, trackUuid: string) {
  for (let index = sourceSet.sourceTracks.length - 1; index >= 0; index -= 1) {
    if (sourceSet.sourceTracks[index].uuid === trackUuid) {
      sourceSet.sourceTracks.splice(index, 1);
    }
  }
}

function unlinkTrackFromOtherSets(realm: Realm, track: SourceTrack, targetSet: SourceSet) {
  const linkedSets = realm.objects(SourceSet).filtered('ANY sourceTracks.uuid == $0', track.uuid);
  for (const sourceSet of Array.from(linkedSets)) {
    if (sourceSet.uuid !== targetSet.uuid) {
      removeTrackFromSet(sourceSet, track.uuid);
    }
  }
}

function removeSetFromSource(source: Source, sourceSetUuid: string) {
  for (let index = source.sourceSets.length - 1; index >= 0; index -= 1) {
    if (source.sourceSets[index].uuid === sourceSetUuid) {
      source.sourceSets.splice(index, 1);
    }
  }
}

function unlinkSetFromOtherSources(realm: Realm, sourceSet: SourceSet, targetSource: Source) {
  const linkedSources = realm.objects(Source).filtered('ANY sourceSets.uuid == $0', sourceSet.uuid);
  for (const source of Array.from(linkedSources)) {
    if (source.uuid !== targetSource.uuid) {
      removeSetFromSource(source, sourceSet.uuid);
    }
  }
}

/** Decode the wire mask on write; released Realm records and callers keep boolean features. */
function artistFeatures(resource: ArtistResource): Features {
  const has = (feature: ArtistFeature) => hasArtistFeature(resource, feature);
  return {
    descriptions: has(ArtistFeature.Descriptions),
    eras: has(ArtistFeature.Eras),
    multiple_sources: has(ArtistFeature.MultipleSources),
    reviews: has(ArtistFeature.Reviews),
    ratings: has(ArtistFeature.Ratings),
    tours: has(ArtistFeature.Tours),
    taper_notes: has(ArtistFeature.TaperNotes),
    source_information: has(ArtistFeature.SourceInformation),
    sets: has(ArtistFeature.Sets),
    per_show_venues: has(ArtistFeature.PerShowVenues),
    per_source_venues: has(ArtistFeature.PerSourceVenues),
    venue_coords: has(ArtistFeature.VenueCoords),
    songs: has(ArtistFeature.Songs),
    years: has(ArtistFeature.Years),
    track_md5s: has(ArtistFeature.TrackMd5s),
    review_titles: has(ArtistFeature.ReviewTitles),
    jam_charts: has(ArtistFeature.JamCharts),
    setlist_data_incomplete: has(ArtistFeature.SetlistDataIncomplete),
    track_names: has(ArtistFeature.TrackNames),
    venue_past_names: has(ArtistFeature.VenuePastNames),
    reviews_have_ratings: has(ArtistFeature.ReviewsHaveRatings),
    track_durations: has(ArtistFeature.TrackDurations),
    can_have_flac: has(ArtistFeature.CanHaveFlac),
    normalization: has(ArtistFeature.Normalization),
  };
}

function applyArtist(realm: Realm, resource: ArtistResource) {
  const uuid = decodeUuidCatalogId(resource.id, 'artist');
  return realm.create(
    Artist,
    {
      uuid,
      createdAt: requiredDate(resource.created_at, 'artist.created_at'),
      updatedAt: requiredDate(resource.updated_at, 'artist.updated_at'),
      deletedAt: null,
      musicbrainzId: resource.musicbrainz_id ?? '',
      name: resource.name,
      featured: resource.featured,
      slug: resource.slug,
      sortName: resource.sort_name ?? resource.name,
      featuresRaw: JSON.stringify(artistFeatures(resource)),
      upstreamSourcesRaw: JSON.stringify(resource.upstream_sources),
      popularity: catalogPopularitySnapshot(resource.popularity),
      showCount: resource.show_count,
      sourceCount: resource.source_count,
    } as unknown as Realm.Unmanaged<Artist>,
    Realm.UpdateMode.Modified
  );
}

function applyYear(realm: Realm, resource: YearResource) {
  const uuid = decodeUuidCatalogId(resource.id, 'year');
  const artistUuid = decodeUuidCatalogId(resource.artist_id, 'artist');
  return realm.create(
    Year,
    {
      uuid,
      artistUuid,
      createdAt: requiredDate(resource.created_at, 'year.created_at'),
      updatedAt: requiredDate(resource.updated_at, 'year.updated_at'),
      deletedAt: null,
      showCount: resource.show_count,
      sourceCount: resource.source_count,
      duration: resource.duration,
      avgDuration: resource.avg_duration,
      avgRating: resource.avg_rating,
      year: resource.year,
      popularity: catalogPopularitySnapshot(resource.popularity),
    } as unknown as Realm.Unmanaged<Year>,
    Realm.UpdateMode.Modified
  );
}

function applyTour(realm: Realm, resource: TourResource) {
  const uuid = decodeUuidCatalogId(resource.id, 'tour');
  const artistUuid = decodeUuidCatalogId(resource.artist_id, 'artist');
  const createdAt = requiredDate(resource.created_at, 'tour.created_at');
  const updatedAt = requiredDate(resource.updated_at, 'tour.updated_at');
  const startDate = optionalDate(resource.start_date, 'tour.start_date');
  const endDate = optionalDate(resource.end_date, 'tour.end_date');
  return realm.create(
    Tour,
    {
      uuid,
      artistUuid,
      createdAt,
      updatedAt,
      deletedAt: null,
      startDate,
      endDate,
      name: resource.name,
      slug: resource.slug,
      upstreamIdentifier: resource.upstream_identifier,
      showCount: resource.show_count,
    } as unknown as Realm.Unmanaged<Tour>,
    Realm.UpdateMode.Modified
  );
}

function applyImportedVenue(realm: Realm, resource: ImportedVenueResource) {
  const uuid = decodeUuidCatalogId(resource.id, 'imported_venue');
  const artistUuid = decodeUuidCatalogId(resource.artist_id, 'artist');
  const name = resource.name ?? '';
  return realm.create(
    Venue,
    {
      uuid,
      artistUuid,
      createdAt: requiredDate(resource.created_at, 'imported_venue.created_at'),
      updatedAt: requiredDate(resource.updated_at, 'imported_venue.updated_at'),
      deletedAt: realm.objectForPrimaryKey(Venue, uuid)?.deletedAt ?? null,
      latitude: resource.latitude,
      longitude: resource.longitude,
      name,
      location: resource.location ?? '',
      upstreamIdentifier: resource.upstream_identifier ?? '',
      slug: resource.slug ?? '',
      pastNames: resource.past_names,
      sortName: name,
      showsAtVenue: resource.show_count,
    } as unknown as Realm.Unmanaged<Venue>,
    Realm.UpdateMode.Modified
  );
}

function applyImportedSong(realm: Realm, resource: ImportedSongResource) {
  const uuid = decodeUuidCatalogId(resource.id, 'imported_song');
  const artistUuid = decodeUuidCatalogId(resource.artist_id, 'artist');
  return realm.create(
    Song,
    {
      uuid,
      artistUuid,
      createdAt: requiredDate(resource.created_at, 'imported_song.created_at'),
      updatedAt: requiredDate(resource.updated_at, 'imported_song.updated_at'),
      deletedAt: realm.objectForPrimaryKey(Song, uuid)?.deletedAt ?? null,
      name: resource.name,
      slug: resource.slug,
      upstreamIdentifier: resource.upstream_identifier,
      sortName: resource.name,
      showsPlayedAt: resource.setlist_show_count,
      normalizedSongId: resource.normalized_song_id ?? null,
    } as unknown as Realm.Unmanaged<Song>,
    Realm.UpdateMode.Modified
  );
}

function applyNormalizedVenue(realm: Realm, resource: VenueResource) {
  const id = retainShortCatalogId(resource.id, 'venue');
  const parentId = resource.parent_id
    ? retainShortCatalogId(resource.parent_id, 'venue')
    : undefined;
  return realm.create(
    NormalizedVenue,
    {
      id,
      globalShowCount: resource.global_show_count,
      name: resource.name,
      kind: resource.kind,
      parentId: parentId ?? null,
      city: resource.city,
      region: resource.region,
      country: resource.country,
      latitude: resource.latitude,
      longitude: resource.longitude,
      coordinatePrecision: resource.coordinate_precision,
      names: resource.names,
      // Older responses lack history. Only an explicit empty list clears a cached timeline.
      ...(resource.name_periods && { namePeriods: resource.name_periods }),
    } as unknown as Realm.Unmanaged<NormalizedVenue>,
    Realm.UpdateMode.Modified
  );
}

function applyArtistVenue(realm: Realm, resource: ArtistVenueResource) {
  const id = retainShortCatalogId(resource.id, 'artist_venue');
  const artistUuid = decodeUuidCatalogId(resource.artist_id, 'artist');
  const createdAt = requiredDate(resource.created_at, 'artist_venue.created_at');
  const updatedAt = requiredDate(resource.updated_at, 'artist_venue.updated_at');
  const venue = applyNormalizedVenue(realm, resource.venue);
  const artist = requireObject(realm, Artist, artistUuid, 'artist');
  return realm.create(
    ArtistVenue,
    {
      id,
      artistUuid,
      venueId: venue.id,
      artistShowCount: resource.artist_show_count,
      createdAt,
      updatedAt,
      artist,
      venue,
    },
    Realm.UpdateMode.Modified
  );
}

function applyNormalizedSongReference(realm: Realm, resource: SongResource) {
  const id = retainShortCatalogId(resource.id, 'song');
  const artistUuid = decodeUuidCatalogId(resource.artist_id, 'artist');
  const artist = requireObject(realm, Artist, artistUuid, 'artist');
  return realm.create(
    NormalizedSong,
    {
      id,
      artistUuid,
      name: resource.name,
      kind: resource.kind,
      artist,
    } as unknown as Realm.Unmanaged<NormalizedSong>,
    Realm.UpdateMode.Modified
  );
}

function applyNormalizedSongDetail(realm: Realm, resource: SongDetailResource) {
  const song = applyNormalizedSongReference(realm, resource);
  return realm.create(
    NormalizedSong,
    {
      id: song.id,
      slug: resource.slug,
      originalArtist: resource.original_artist,
      aliases: resource.aliases,
      matchedTrackCount: resource.matched_track_count,
      matchedShowCount: resource.matched_show_count,
    } as unknown as Realm.Unmanaged<NormalizedSong>,
    Realm.UpdateMode.Modified
  );
}

function applyShowSummary(realm: Realm, resource: ShowSummaryResource) {
  const uuid = decodeUuidCatalogId(resource.id, 'show');
  const artistUuid = decodeUuidCatalogId(resource.artist_id, 'artist');
  const yearUuid = resource.year_id ? decodeUuidCatalogId(resource.year_id, 'year') : undefined;
  const tourUuid = resource.tour_id ? decodeUuidCatalogId(resource.tour_id, 'tour') : undefined;

  if (resource.year) {
    const embeddedYear = applyYear(realm, resource.year);
    if (yearUuid !== embeddedYear.uuid) {
      throw new CatalogApplyError(`Show ${uuid} has inconsistent year identities.`);
    }
    requireMatchingArtist(embeddedYear.artistUuid, artistUuid, `Show ${uuid}'s year`);
  }
  if (resource.tour) {
    const embeddedTour = applyTour(realm, resource.tour);
    if (tourUuid !== embeddedTour.uuid) {
      throw new CatalogApplyError(`Show ${uuid} has inconsistent tour identities.`);
    }
    requireMatchingArtist(embeddedTour.artistUuid, artistUuid, `Show ${uuid}'s tour`);
  }

  const importedVenue = resource.imported_venue
    ? applyImportedVenue(realm, resource.imported_venue)
    : undefined;
  const artistVenue = resource.artist_venue
    ? applyArtistVenue(realm, resource.artist_venue)
    : undefined;
  const artist = requireObject(realm, Artist, artistUuid, 'artist');
  const tour = tourUuid ? requireObject(realm, Tour, tourUuid, 'tour') : undefined;
  const year = yearUuid ? requireObject(realm, Year, yearUuid, 'year') : undefined;
  if (year) {
    requireMatchingArtist(year.artistUuid, artistUuid, `Show ${uuid}'s year`);
  }
  if (tour) {
    requireMatchingArtist(tour.artistUuid, artistUuid, `Show ${uuid}'s tour`);
  }
  if (importedVenue) {
    requireMatchingArtist(importedVenue.artistUuid, artistUuid, `Show ${uuid}'s imported venue`);
  }
  if (artistVenue) {
    requireMatchingArtist(artistVenue.artistUuid, artistUuid, `Show ${uuid}'s artist venue`);
  }

  return realm.create(
    Show,
    {
      uuid,
      artistUuid,
      yearUuid: yearUuid ?? null,
      venueUuid: importedVenue?.uuid ?? null,
      tourUuid: tourUuid ?? null,
      createdAt: requiredDate(resource.created_at, 'show.created_at'),
      updatedAt: requiredDate(resource.updated_at, 'show.updated_at'),
      deletedAt: null,
      date: requiredDate(resource.date, 'show.date'),
      avgRating: resource.avg_rating,
      avgDuration: resource.avg_duration,
      displayDate: resource.display_date,
      mostRecentSourceUpdatedAt: requiredDate(
        resource.most_recent_source_updated_at,
        'show.most_recent_source_updated_at'
      ),
      hasSoundboardSource: resource.has_soundboard_source,
      hasStreamableFlacSource: resource.has_streamable_flac_source,
      sourceCount: resource.source_count,
      popularity: catalogPopularitySnapshot(resource.popularity),
      venue: importedVenue ?? null,
      tour: tour ?? null,
      artist,
      artistVenue: artistVenue ?? null,
    } as unknown as Realm.Unmanaged<Show>,
    Realm.UpdateMode.Modified
  );
}

interface AppliedSongReference {
  song: NormalizedSong;
  artistUuid: string;
  resource: SongResource;
}

function normalizationProperties(
  realm: Realm,
  resource: TrackNormalizationResource,
  artistUuid: string,
  targetSong?: AppliedSongReference
) {
  return {
    state: resource.state,
    reason: resource.reason,
    parts: resource.parts.map((part) => ({
      ordinal: part.ordinal,
      text: part.text,
      state: part.state,
      qualifiers: part.qualifiers,
      notes: part.notes,
      segueAfter: part.segue_after,
      song: part.song ? applyTrackSongReference(realm, part.song, artistUuid, targetSong) : null,
    })),
  };
}

function applyTrackSongReference(
  realm: Realm,
  resource: SongResource,
  artistUuid: string,
  targetSong?: AppliedSongReference
) {
  // The owning song was already validated and applied. Compare payload fields
  // rather than reading the same Realm object for every matching recording.
  if (
    targetSong &&
    resource.id === targetSong.resource.id &&
    resource.artist_id === targetSong.resource.artist_id &&
    resource.name === targetSong.resource.name &&
    resource.kind === targetSong.resource.kind
  ) {
    requireMatchingArtist(
      targetSong.artistUuid,
      artistUuid,
      `Track normalization song ${resource.id}`
    );
    return targetSong.song;
  }
  const song = applyNormalizedSongReference(realm, resource);
  requireMatchingArtist(song.artistUuid, artistUuid, `Track normalization song ${song.id}`);
  if (targetSong && resource.id === targetSong.resource.id) {
    // Later parts compare against the last applied correction, not the root payload.
    targetSong.resource = resource;
  }
  return song;
}

/**
 * Every stored track can be played. Show pages, history and playlists queue
 * stored tracks without checking for audio, and the player throws on a track
 * with no URL, so the mapper refuses a track that has neither.
 */
export function trackHasAudio(resource: Pick<TrackResource, 'mp3_url' | 'flac_url'>) {
  return !!resource.mp3_url || !!resource.flac_url;
}

function trackScalarProperties(
  realm: Realm,
  resource: TrackResource,
  targetSong?: AppliedSongReference
) {
  const uuid = decodeUuidCatalogId(resource.id, 'track');
  const sourceUuid = decodeUuidCatalogId(resource.source_id, 'source');
  const sourceSetUuid = decodeUuidCatalogId(resource.source_set_id, 'source_set');
  const showUuid = decodeUuidCatalogId(resource.show_id, 'show');
  const artistUuid = decodeUuidCatalogId(resource.artist_id, 'artist');
  const artist = requireObject(realm, Artist, artistUuid, 'artist');
  if (!trackHasAudio(resource)) {
    throw new CatalogApplyError(`Track ${uuid} has no playable audio URL.`);
  }

  // UpdateMode.Modified preserves omitted fields. Offsets belong only to this title.
  const footnotes = Array.isArray(resource.footnotes)
    ? validFootnotes(resource.title, resource.footnotes)
    : realm.objectForPrimaryKey(SourceTrack, uuid)?.title === resource.title
      ? undefined
      : [];

  return {
    uuid,
    sourceUuid,
    sourceSetUuid,
    ...(footnotes && { footnotes }),
    showUuid,
    artistUuid,
    createdAt: requiredDate(resource.created_at, 'track.created_at'),
    updatedAt: requiredDate(resource.updated_at, 'track.updated_at'),
    deletedAt: null,
    trackPosition: resource.track_position,
    duration: resource.duration,
    title: resource.title,
    slug: resource.slug,
    shortId: resource.short_id,
    upstreamSlug: resource.upstream_slug,
    normalizedSlug: resource.normalized_slug,
    mp3Url: resource.mp3_url,
    mp3Md5: resource.mp3_md5,
    flacUrl: resource.flac_url,
    flacMd5: resource.flac_md5,
    artist,
    normalization: normalizationProperties(realm, resource.normalization, artistUuid, targetSong),
  };
}

function applyTrackResource(realm: Realm, resource: TrackResource) {
  const properties = trackScalarProperties(realm, resource);
  const show = requireObject(realm, Show, properties.showUuid, 'show');
  const source = requireObject(realm, Source, properties.sourceUuid, 'source');
  const sourceSet = requireObject(realm, SourceSet, properties.sourceSetUuid, 'source set');

  if (
    show.artistUuid !== properties.artistUuid ||
    source.artistUuid !== properties.artistUuid ||
    source.showUuid !== properties.showUuid ||
    sourceSet.artistUuid !== properties.artistUuid ||
    sourceSet.sourceUuid !== properties.sourceUuid
  ) {
    throw new CatalogApplyError(`Track ${properties.uuid} has inconsistent recording parents.`);
  }
  const year = show.yearUuid ? requireObject(realm, Year, show.yearUuid, 'year') : undefined;
  if (year) {
    requireMatchingArtist(
      year.artistUuid,
      properties.artistUuid,
      `Track ${properties.uuid}'s year`
    );
  }

  const track = realm.create(
    SourceTrack,
    {
      ...properties,
      year: year ?? null,
      show,
      source,
    } as unknown as Realm.Unmanaged<SourceTrack>,
    Realm.UpdateMode.Modified
  );
  unlinkTrackFromOtherSets(realm, track, sourceSet);
  return track;
}

function applySongTrackResource(
  realm: Realm,
  resource: TrackResource,
  target: AppliedSongReference
) {
  const { song } = target;
  const properties = trackScalarProperties(realm, resource, target);
  requireMatchingArtist(properties.artistUuid, song.artistUuid, `Track ${properties.uuid}`);
  if (
    !resource.normalization.parts.some(
      (part) => part.state === 'matched' && part.song?.id === song.id
    )
  ) {
    throw new CatalogApplyError(
      `Track ${properties.uuid} does not contain a matched part for song ${song.id}.`
    );
  }

  const show = requireObject(realm, Show, properties.showUuid, 'show');
  requireMatchingArtist(show.artistUuid, song.artistUuid, `Track ${properties.uuid}'s show`);
  const year = show.yearUuid ? requireObject(realm, Year, show.yearUuid, 'year') : undefined;
  const source = realm.objectForPrimaryKey(Source, properties.sourceUuid);
  if (
    source &&
    (source.artistUuid !== song.artistUuid || source.showUuid !== properties.showUuid)
  ) {
    throw new CatalogApplyError(`Track ${properties.uuid} has an inconsistent source parent.`);
  }

  return realm.create(
    SourceTrack,
    {
      ...properties,
      year: year ?? null,
      show,
      ...(source ? { source } : {}),
    } as unknown as Realm.Unmanaged<SourceTrack>,
    Realm.UpdateMode.Modified
  );
}

function applySourceSetResource(
  realm: Realm,
  resource: Omit<SourceSetResource, 'tracks'> & { tracks?: TrackResource[] }
) {
  const uuid = decodeUuidCatalogId(resource.id, 'source_set');
  const sourceUuid = decodeUuidCatalogId(resource.source_id, 'source');
  const artistUuid = decodeUuidCatalogId(resource.artist_id, 'artist');
  const source = requireObject(realm, Source, sourceUuid, 'source');
  if (source.artistUuid !== artistUuid) {
    throw new CatalogApplyError(`Source set ${uuid} has an inconsistent artist parent.`);
  }

  const sourceSet = realm.create(
    SourceSet,
    {
      uuid,
      sourceUuid,
      artistUuid,
      createdAt: requiredDate(resource.created_at, 'source_set.created_at'),
      updatedAt: requiredDate(resource.updated_at, 'source_set.updated_at'),
      deletedAt: null,
      index: resource.index,
      isEncore: resource.is_encore,
      name: resource.name,
    } as unknown as Realm.Unmanaged<SourceSet>,
    Realm.UpdateMode.Modified
  );
  unlinkSetFromOtherSources(realm, sourceSet, source);

  // A resolver set is a shallow parent, not a replacement of playable tracks.
  if (!resource.tracks) {
    if (!source.sourceSets.some((candidate) => candidate.uuid === sourceSet.uuid)) {
      const orderedSets = [...source.sourceSets, sourceSet].sort(
        (left, right) => left.index - right.index
      );
      source.sourceSets.splice(0, source.sourceSets.length, ...orderedSets);
    }
    return sourceSet;
  }

  const returnedTracks = resource.tracks.map((track) => {
    const trackSourceUuid = decodeUuidCatalogId(track.source_id, 'source');
    const trackSourceSetUuid = decodeUuidCatalogId(track.source_set_id, 'source_set');
    if (trackSourceUuid !== sourceUuid || trackSourceSetUuid !== uuid) {
      throw new CatalogApplyError(`Track ${track.id} has an inconsistent set parent.`);
    }
    return applyTrackResource(realm, track);
  });
  const returnedIds = new Set(returnedTracks.map((track) => track.uuid));
  for (const existing of sourceSet.sourceTracks) {
    if (
      !returnedIds.has(existing.uuid) &&
      existing.sourceSetUuid === uuid &&
      existing.deletedAt == null
    ) {
      existing.deletedAt = new Date();
    }
  }
  sourceSet.sourceTracks.splice(0, sourceSet.sourceTracks.length, ...returnedTracks);
  return sourceSet;
}

function applySourceResource(
  realm: Realm,
  resource: Omit<SourceResource, 'sets' | 'links'> & Partial<Pick<SourceResource, 'sets' | 'links'>>
) {
  const uuid = decodeUuidCatalogId(resource.id, 'source');
  const artistUuid = decodeUuidCatalogId(resource.artist_id, 'artist');
  const showUuid = decodeUuidCatalogId(resource.show_id, 'show');
  const artist = requireObject(realm, Artist, artistUuid, 'artist');
  const show = requireObject(realm, Show, showUuid, 'show');
  if (show.artistUuid !== artistUuid) {
    throw new CatalogApplyError(`Source ${uuid} has an inconsistent show parent.`);
  }
  const importedVenue = resource.imported_venue
    ? applyImportedVenue(realm, resource.imported_venue)
    : undefined;
  if (importedVenue) {
    requireMatchingArtist(importedVenue.artistUuid, artistUuid, `Source ${uuid}'s imported venue`);
  }
  for (const link of resource.links ?? []) {
    if (decodeUuidCatalogId(link.source_id, 'source') !== uuid) {
      throw new CatalogApplyError(`Source ${uuid} has an inconsistent link parent.`);
    }
  }

  const returnedSetIds = (resource.sets ?? []).map((set) =>
    decodeUuidCatalogId(set.id, 'source_set')
  );
  requireUniqueIds(returnedSetIds, `Source ${uuid}'s set membership`);
  const returnedTrackIds = (resource.sets ?? []).flatMap((set) =>
    set.tracks.map((track) => decodeUuidCatalogId(track.id, 'track'))
  );
  requireUniqueIds(returnedTrackIds, `Source ${uuid}'s track membership`);

  const source = realm.create(
    Source,
    {
      uuid,
      artistUuid,
      showUuid,
      venueUuid: importedVenue?.uuid ?? null,
      createdAt: requiredDate(resource.created_at, 'source.created_at'),
      updatedAt: requiredDate(resource.updated_at, 'source.updated_at'),
      deletedAt: null,
      displayDate: resource.display_date,
      isSoundboard: resource.is_soundboard,
      isRemaster: resource.is_remaster,
      hasJamcharts: resource.has_jamcharts,
      avgRating: resource.avg_rating,
      numReviews: resource.num_reviews,
      numRatings: resource.num_ratings,
      avgRatingWeighted: resource.avg_rating_weighted,
      duration: resource.duration,
      upstreamIdentifier: resource.upstream_identifier,
      description: resource.description,
      taperNotes: resource.taper_notes,
      source: resource.source,
      taper: resource.taper,
      transferrer: resource.transferrer,
      lineage: resource.lineage,
      flacType: resource.flac_type,
      reviewCount: resource.review_count,
      linksRaw: resource.links
        ? JSON.stringify(resource.links)
        : (realm.objectForPrimaryKey(Source, uuid)?.linksRaw ?? '[]'),
      artist,
    } as unknown as Realm.Unmanaged<Source>,
    Realm.UpdateMode.Modified
  );

  if (resource.recording_type) {
    const details = resource.recording_details;
    realm.create(
      SourceRecording,
      {
        sourceUuid: uuid,
        type: resource.recording_type,
        // Summaries may include the type without the full recording notes.
        ...(resource.sets || details
          ? {
              equipment: details?.equipment ?? null,
              micPosition: details?.mic_position ?? null,
              mix: details?.mix ?? null,
              issues: details?.issues?.map((issue) => issue.description) ?? [],
            }
          : {}),
      },
      Realm.UpdateMode.Modified
    );
  }

  if (!resource.sets) {
    return source;
  }

  const returnedSets = resource.sets.map((set) => {
    const setSourceUuid = decodeUuidCatalogId(set.source_id, 'source');
    if (setSourceUuid !== uuid) {
      throw new CatalogApplyError(`Source set ${set.id} has an inconsistent source parent.`);
    }
    return applySourceSetResource(realm, set);
  });
  const returnedIds = new Set(returnedSets.map((set) => set.uuid));
  for (const existing of source.sourceSets) {
    if (
      !returnedIds.has(existing.uuid) &&
      existing.sourceUuid === uuid &&
      existing.deletedAt == null
    ) {
      existing.deletedAt = new Date();
    }
  }
  source.sourceSets.splice(0, source.sourceSets.length, ...returnedSets);
  return source;
}

/** Applies the exact artists query result without deleting catalog entity rows. */
/**
 * The artist list holds featured and listed artists only. An artist missing
 * from it leaves the browse list but stays stored, since favorites, history
 * and links can still name it.
 */
export function applyArtistList(realm: Realm, resources: ArtistResource[]) {
  const artists = resources.map((resource) => applyArtist(realm, resource));
  const listed = new Set(artists.map((artist) => artist.uuid));
  for (const artist of realm.objects(Artist).filtered('inBrowseList == true')) {
    if (!listed.has(artist.uuid)) {
      artist.inBrowseList = false;
    }
  }
  for (const artist of artists) {
    artist.inBrowseList = true;
  }
  return artists;
}

/** Applies one artist's complete year list without changing other artist collections. */
export function applyArtistYears(realm: Realm, artistUuid: string, resources: YearResource[]) {
  requireObject(realm, Artist, artistUuid, 'artist');
  const years = resources.map((yearResource) => {
    const year = applyYear(realm, yearResource);
    requireMatchingArtist(year.artistUuid, artistUuid, `Year ${year.uuid}`);
    return year;
  });
  return reconcileExactMembership(
    realm.objects(Year).filtered('artistUuid == $0', artistUuid),
    years,
    `Artist ${artistUuid}'s year membership`,
    new Date()
  );
}

export function applyArtistTours(realm: Realm, artistUuid: string, resources: TourResource[]) {
  const tours = resources.map((resource) => {
    const tour = applyTour(realm, resource);
    requireMatchingArtist(tour.artistUuid, artistUuid, `Tour ${tour.uuid}`);
    return tour;
  });

  reconcileExactMembership(
    realm.objects(Tour).filtered('artistUuid == $0', artistUuid),
    tours,
    `Artist ${artistUuid}'s tours`,
    new Date()
  );

  return resources.map((tour) => tour.id);
}

export function applyTourDetail(realm: Realm, artistUuid: string, resource: TourWithShowsResource) {
  const tour = applyTour(realm, resource);
  requireMatchingArtist(tour.artistUuid, artistUuid, `Tour ${tour.uuid}`);
  applyShowCollection(realm, resource.shows, `Tour ${tour.uuid}'s shows`, (show) => {
    requireMatchingArtist(show.artistUuid, artistUuid, `Show ${show.uuid}`);
    if (show.tourUuid !== tour.uuid) {
      throw new CatalogApplyError('Inconsistent tour membership.');
    }
  });
}

/** Resolver patches update shared records; omitted child lists retain their membership. */
export function applyResolvedEntities(realm: Realm, entities: CatalogResolveResponse['entities']) {
  for (const resource of entities.artists) {
    applyArtist(realm, resource);
  }
  for (const resource of entities.years) {
    applyYear(realm, resource);
  }
  for (const resource of entities.tours) {
    applyTour(realm, resource);
  }
  for (const resource of entities.imported_venues) {
    applyImportedVenue(realm, resource);
  }
  for (const resource of entities.imported_songs) {
    applyImportedSong(realm, resource);
  }
  for (const resource of entities.venues) {
    applyNormalizedVenue(realm, resource);
  }
  for (const resource of entities.songs) {
    applyNormalizedSongDetail(realm, resource);
  }
  for (const resource of entities.artist_venues) {
    applyArtistVenue(realm, resource);
  }
  for (const resource of entities.shows) {
    applyShowSummary(realm, resource);
  }
  for (const resource of entities.sources) {
    applySourceResource(realm, resource);
  }
  for (const resource of entities.source_sets) {
    applySourceSetResource(realm, resource);
  }
  for (const resource of entities.tracks) {
    applyTrack(realm, resource);
  }
}

/** Applies one complete year's show summaries without changing other years. */
export function applyYearDetail(
  realm: Realm,
  artistUuid: string,
  yearUuid: string,
  resource: YearWithShowsResource
) {
  requireObject(realm, Artist, artistUuid, 'artist');
  const year = applyYear(realm, resource);
  if (year.uuid !== yearUuid) {
    throw new CatalogApplyError(`Year ${year.uuid} does not match requested year ${yearUuid}.`);
  }
  requireMatchingArtist(year.artistUuid, artistUuid, `Year ${year.uuid}`);
  const shows = resource.shows.map((showResource) => {
    const show = applyShowSummary(realm, showResource);
    requireMatchingArtist(show.artistUuid, artistUuid, `Show ${show.uuid}`);
    if (show.yearUuid !== yearUuid) {
      throw new CatalogApplyError(`Show ${show.uuid} has an inconsistent year parent.`);
    }
    return show;
  });
  return reconcileExactMembership(
    realm.objects(Show).filtered('artistUuid == $0 AND yearUuid == $1', artistUuid, yearUuid),
    shows,
    `Year ${yearUuid}'s show membership`,
    new Date()
  );
}

/** Applies a full show and owns only this show's active source membership. */
export function applyFullShow(realm: Realm, resource: ShowResource) {
  const show = applyShowSummary(realm, resource);
  requireUniqueIds(
    resource.sources.map((source) => decodeUuidCatalogId(source.id, 'source')),
    `Show ${show.uuid}'s source membership`
  );
  requireUniqueIds(
    resource.sources.flatMap((source) =>
      source.sets.map((set) => decodeUuidCatalogId(set.id, 'source_set'))
    ),
    `Show ${show.uuid}'s set membership`
  );
  requireUniqueIds(
    resource.sources.flatMap((source) =>
      source.sets.flatMap((set) =>
        set.tracks.map((track) => decodeUuidCatalogId(track.id, 'track'))
      )
    ),
    `Show ${show.uuid}'s track membership`
  );
  const returnedSources = resource.sources.map((sourceResource) => {
    const sourceShowUuid = decodeUuidCatalogId(sourceResource.show_id, 'show');
    if (sourceShowUuid !== show.uuid) {
      throw new CatalogApplyError(`Source ${sourceResource.id} has an inconsistent show parent.`);
    }
    return applySourceResource(realm, sourceResource);
  });
  const returnedIds = new Set(returnedSources.map((source) => source.uuid));
  const existingSources = realm.objects(Source).filtered('showUuid == $0', show.uuid);
  for (const existing of existingSources) {
    if (!returnedIds.has(existing.uuid) && existing.deletedAt == null) {
      existing.deletedAt = new Date();
    }
  }
  return [show.uuid];
}

/** Applies a full source and owns only this source's set/track membership. */
export function applyFullSource(realm: Realm, resource: SourceResource) {
  return [applySourceResource(realm, resource).uuid];
}

/** Applies one complete track and repairs its single parent-set membership. */
export function applyTrack(realm: Realm, resource: TrackResource) {
  const track = applyTrackResource(realm, resource);
  const sourceSet = requireObject(realm, SourceSet, track.sourceSetUuid, 'source set');
  if (!sourceSet.sourceTracks.some((candidate) => candidate.uuid === track.uuid)) {
    const orderedTracks = [...sourceSet.sourceTracks, track].sort(
      (left, right) => left.trackPosition - right.trackPosition
    );
    sourceSet.sourceTracks.splice(0, sourceSet.sourceTracks.length, ...orderedTracks);
  }
  return [track.uuid];
}

function applyShowCollection(
  realm: Realm,
  resources: ShowSummaryResource[],
  description: string,
  validate: (show: Show) => void
) {
  requireUniqueIds(
    resources.map((resource) => resource.id),
    description
  );
  return resources.map((resource) => {
    const show = applyShowSummary(realm, resource);
    validate(show);
    return show;
  });
}

/** A feed patches returned rows without deleting any shared catalog membership. */
export function applyShowSummaries(realm: Realm, resources: ShowSummaryResource[]) {
  return applyShowCollection(realm, resources, 'Show feed', () => {});
}

/**
 * An artist's complete show list, for the compact artist page. Like the other
 * browse lists, it owns visibility: a show it no longer returns is marked
 * deleted, so Library can still open a downloaded copy.
 */
export function applyArtistShows(
  realm: Realm,
  artistUuid: string,
  resources: ShowSummaryResource[]
) {
  const shows = applyShowCollection(realm, resources, `Artist ${artistUuid}'s shows`, (show) =>
    requireMatchingArtist(show.artistUuid, artistUuid, `Show ${show.uuid}`)
  );
  const returned = new Set(shows.map((show) => show.uuid));
  pruneBrowseRows(
    realm.objects(Show).filtered('artistUuid == $0', artistUuid),
    returned,
    (row) => row.uuid
  );
  return shows;
}

/** A search result can supply a missing artist without refreshing the whole catalog. */
export function seedCatalogSearchArtist(realm: Realm, artist: ArtistResource) {
  const uuid = decodeUuidCatalogId(artist.id, 'artist');
  // Search is a snapshot. Keep an existing artist's metadata and deletion state.
  if (!realm.objectForPrimaryKey(Artist, uuid)) {
    applyArtist(realm, artist);
  }
}

/** Browse owns visibility; metadata patches retain rows and their existing links. */
function pruneBrowseRows<T extends { deletedAt?: Date }>(
  rows: Iterable<T>,
  returned: ReadonlySet<string>,
  identity: (row: T) => string
) {
  const now = new Date();
  for (const row of rows) {
    if (returned.has(identity(row))) {
      row.deletedAt = undefined;
    } else if (row.deletedAt == null) {
      row.deletedAt = now;
    }
  }
}

/** Browse only prunes the artist's selected catalog; imported display facts survive canonical reads. */
export function applyArtistVenues(
  realm: Realm,
  artistUuid: string,
  resources: ArtistVenueEntryResource[]
) {
  const artist = requireObject(realm, Artist, artistUuid, 'artist');
  const resultIds = resources.map((entry) => {
    const value = entry as unknown as {
      kind: string;
      artist_venue: ArtistVenueResource | null;
      imported_venue: ImportedVenueResource | null;
    };
    if (value.kind === 'artist_venue') {
      if (!value.artist_venue || value.imported_venue !== null) {
        throw new CatalogApplyError('Artist venue entry has inconsistent kind and target.');
      }
      const artistVenue = applyArtistVenue(realm, value.artist_venue);
      requireMatchingArtist(artistVenue.artistUuid, artistUuid, `Artist venue ${artistVenue.id}`);
      return value.artist_venue.id;
    }
    if (value.kind === 'imported_venue') {
      if (!value.imported_venue || value.artist_venue !== null) {
        throw new CatalogApplyError('Imported venue entry has inconsistent kind and target.');
      }
      const importedVenue = applyImportedVenue(realm, value.imported_venue);
      requireMatchingArtist(importedVenue.artistUuid, artistUuid, `Venue ${importedVenue.uuid}`);
      return value.imported_venue.id;
    }
    throw new CatalogApplyError(`Unknown artist venue entry kind: ${value.kind}.`);
  });
  requireUniqueIds(resultIds, `Artist ${artistUuid}'s venue browse membership`);
  const returned = new Set(resultIds);
  if (artist.features().normalization) {
    pruneBrowseRows(
      realm.objects(ArtistVenue).filtered('artistUuid == $0', artistUuid),
      returned,
      (row) => row.id
    );
  } else {
    pruneBrowseRows(
      realm.objects(Venue).filtered('artistUuid == $0', artistUuid),
      returned,
      (row) => encodeUuidCatalogId(row.uuid, 'imported_venue')
    );
  }
  return resultIds;
}

/** Canonical song browse owns canonical visibility and leaves imported song records intact. */
export function applyArtistSongs(
  realm: Realm,
  artistUuid: string,
  resources: ArtistSongEntryResource[]
) {
  const artist = requireObject(realm, Artist, artistUuid, 'artist');
  const resultIds = resources.map((entry) => {
    const value = entry as unknown as {
      kind: string;
      song: SongDetailResource | null;
      imported_song: ImportedSongResource | null;
    };
    if (value.kind === 'song') {
      if (!value.song || value.imported_song !== null) {
        throw new CatalogApplyError('Song entry has inconsistent kind and target.');
      }
      const song = applyNormalizedSongDetail(realm, value.song);
      requireMatchingArtist(song.artistUuid, artistUuid, `Song ${song.id}`);
      return value.song.id;
    }
    if (value.kind === 'imported_song') {
      if (!value.imported_song || value.song !== null) {
        throw new CatalogApplyError('Imported song entry has inconsistent kind and target.');
      }
      const song = applyImportedSong(realm, value.imported_song);
      requireMatchingArtist(song.artistUuid, artistUuid, `Imported song ${song.uuid}`);
      return value.imported_song.id;
    }
    throw new CatalogApplyError(`Unknown artist song entry kind: ${value.kind}.`);
  });
  requireUniqueIds(resultIds, `Artist ${artistUuid}'s song browse membership`);
  const returned = new Set(resultIds);
  if (artist.features().normalization) {
    pruneBrowseRows(
      realm.objects(NormalizedSong).filtered('artistUuid == $0', artistUuid),
      returned,
      (row) => row.id
    );
  } else {
    pruneBrowseRows(realm.objects(Song).filtered('artistUuid == $0', artistUuid), returned, (row) =>
      encodeUuidCatalogId(row.uuid, 'imported_song')
    );
  }
  return resultIds;
}

export function applyArtistVenueDetail(
  realm: Realm,
  artistUuid: string,
  resource: ArtistVenueWithShowsResource,
  requestedId: string = resource.venue.id
) {
  applyCatalogRedirect(realm, 'venue', requestedId, resource.venue.id);
  const artistVenue = applyArtistVenue(realm, resource);
  requireMatchingArtist(artistVenue.artistUuid, artistUuid, `Artist venue ${artistVenue.id}`);
  applyShowCollection(
    realm,
    resource.shows,
    `Artist venue ${artistVenue.id}'s show membership`,
    (show) => {
      requireMatchingArtist(show.artistUuid, artistUuid, `Show ${show.uuid}`);
      if (show.artistVenue?.id !== artistVenue.id) {
        throw new CatalogApplyError(`Show ${show.uuid} has an inconsistent artist venue parent.`);
      }
    }
  );
}

export function applyImportedVenueDetail(
  realm: Realm,
  artistUuid: string,
  resource: ImportedVenueWithShowsResource
) {
  const venue = applyImportedVenue(realm, resource);
  requireMatchingArtist(venue.artistUuid, artistUuid, `Imported venue ${venue.uuid}`);
  applyShowCollection(
    realm,
    resource.shows,
    `Imported venue ${venue.uuid}'s show membership`,
    (show) => {
      requireMatchingArtist(show.artistUuid, artistUuid, `Show ${show.uuid}`);
      if (show.venueUuid !== venue.uuid) {
        throw new CatalogApplyError(`Show ${show.uuid} has an inconsistent imported venue parent.`);
      }
    }
  );
}

export function applyVenueDetail(
  realm: Realm,
  resource: VenueWithShowsResource,
  requestedId: string = resource.id
) {
  applyCatalogRedirect(realm, 'venue', requestedId, resource.id);
  const venue = applyNormalizedVenue(realm, resource);
  applyShowCollection(realm, resource.shows, `Venue ${venue.id}'s show membership`, (show) => {
    if (show.artistVenue?.venueId !== venue.id) {
      throw new CatalogApplyError(`Show ${show.uuid} has an inconsistent venue parent.`);
    }
  });
}

/** Online discovery applies shared metadata, but keeps its result membership in memory. */
export function applySongDetail(
  realm: Realm,
  artistUuid: string,
  resource: SongWithShowsResource,
  requestedId: string = resource.id
) {
  applyCatalogRedirect(realm, 'song', requestedId, resource.id);
  const song = applyNormalizedSongDetail(realm, resource);
  requireMatchingArtist(song.artistUuid, artistUuid, `Song ${song.id}`);
  const shows = applyShowCollection(
    realm,
    resource.shows.map((entry) => entry.show),
    `Song ${song.id}'s shows`,
    (show) => requireMatchingArtist(show.artistUuid, artistUuid, `Show ${show.uuid}`)
  );
  return { song, shows };
}

export function applySongTracks(
  realm: Realm,
  artistUuid: string,
  resource: SongWithTracksResource,
  requestedId: string = resource.id
) {
  applyCatalogRedirect(realm, 'song', requestedId, resource.id);
  const song = applyNormalizedSongDetail(realm, resource);
  requireMatchingArtist(song.artistUuid, artistUuid, `Song ${song.id}`);
  requireUniqueIds(
    resource.tracks.map((track) => track.id),
    `Song ${song.id}'s track membership`
  );
  const target = { song, artistUuid, resource };
  const tracks = resource.tracks.map((track) => applySongTrackResource(realm, track, target));
  return { song, tracks };
}

export function applyImportedSongDetail(
  realm: Realm,
  artistUuid: string,
  resource: ImportedSongWithShowsResource
) {
  const song = applyImportedSong(realm, resource);
  requireMatchingArtist(song.artistUuid, artistUuid, `Imported song ${song.uuid}`);
  const shows = applyShowCollection(
    realm,
    resource.shows,
    `Imported song ${song.uuid}'s show membership`,
    (show) => requireMatchingArtist(show.artistUuid, artistUuid, `Show ${show.uuid}`)
  );
  return { song, shows };
}
