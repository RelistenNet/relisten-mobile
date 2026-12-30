import type Realm from 'realm';
import { decodeUuidCatalogId, encodeUuidCatalogId } from '@/relisten/api/catalog/identity';
import type { RelistenApiClient } from '@/relisten/api/client';
import type { LibraryIndex } from './library_index';
import type { SourceTrack } from './models/source_track';
import { exactTrackPath, resolveTrackLink, type TrackLink } from '@/relisten/util/track_link';
import { log } from '@/relisten/util/logging';
import { ensureCatalogArtist, ensureCatalogArtistBySlug } from './catalog_artists';
import { Show } from './models/show';
import { Source } from './models/source';
import { sortSources } from './models/source_sort';
import { upsertShowWithSources } from './models/show_repo';

const logger = log.extend('track-links');

async function refreshShow(
  realm: Realm,
  api: RelistenApiClient,
  uuid: string,
  signal?: AbortSignal
) {
  const { data, superseded } = await api.showWithSources(uuid, { force: true });
  if (!data || superseded || signal?.aborted || realm.isClosed) return;
  if (data.id !== encodeUuidCatalogId(uuid, 'show')) return;
  try {
    return upsertShowWithSources(realm, data);
  } catch (error) {
    logger.warn('Could not refresh linked show', error);
  }
}

// Collection dates can have several performers. Only accept a show from
// this collection on this date, and use the site's first match for a bare date.
async function collectionShow(
  realm: Realm,
  api: RelistenApiClient,
  slug: string,
  date: string,
  selected?: string,
  signal?: AbortSignal
) {
  const collection = await api.collectionBySlug(slug);
  if (!collection.data || collection.superseded || signal?.aborted || realm.isClosed) return;
  const uuid = decodeUuidCatalogId(collection.data.id, 'collection');
  const year = await api.collectionShows(uuid, Number(date.slice(0, 4)));
  if (year.superseded || signal?.aborted || realm.isClosed) return;
  const row = year.data?.find(
    (item) =>
      item.display_date === date &&
      (!selected || item.id === selected || item.id === `show_${selected}`)
  );
  if (!row) return;
  await ensureCatalogArtist(realm, api, decodeUuidCatalogId(row.artist_id, 'artist'));
  if (signal?.aborted || realm.isClosed) return;
  return refreshShow(realm, api, decodeUuidCatalogId(row.id, 'show'), signal);
}

export async function openTrackLink(
  realm: Realm,
  api: RelistenApiClient | null,
  {
    artistSlug,
    date,
    trackSlug,
    tid,
    source,
    show: selected,
  }: TrackLink & { artistSlug: string; date: string; show?: string },
  { libraryIndex, signal }: { libraryIndex?: LibraryIndex; signal?: AbortSignal } = {}
) {
  const cancelled = () => signal?.aborted || realm.isClosed;
  const artist = await ensureCatalogArtistBySlug(realm, api, artistSlug);
  if (cancelled()) return;

  const cached = artist
    ? realm
        .objects(Show)
        .filtered('artistUuid == $0 && displayDate == $1 && deletedAt == nil', artist.uuid, date)[0]
    : undefined;
  let show = cached;
  if (!show) {
    if (!api) return;
    if (artist) {
      const { data, superseded } = await api.showWithSourcesOnDate(artist.uuid, date);
      if (!data || superseded || cancelled()) return;
      if (data.artist_id !== encodeUuidCatalogId(artist.uuid, 'artist')) return;
      show = upsertShowWithSources(realm, data);
    } else {
      show = await collectionShow(realm, api, artistSlug, date, selected, signal);
      if (!show || cancelled()) return;
    }
  }
  const performer = artist ?? show.artist;

  if (api && source && source.length !== 26 && /^\d+$/.test(source)) {
    const { data } = await api.resolveCatalogReferences([
      {
        kind: 'source',
        scheme: 'legacy_integer',
        id: source,
        artist_id: encodeUuidCatalogId(performer.uuid, 'artist'),
      },
    ]);
    if (cancelled()) return;
    // An unresolved integer must still restrict the search to that recording.
    source = data?.references[0]?.target?.id ?? source;
  }

  const showUuid = show.uuid;
  const tapes = realm.objects(Source).filtered('showUuid == $0 && deletedAt == nil', showUuid);
  const lookup = () =>
    resolveTrackLink(
      sortSources(tapes, libraryIndex),
      { trackSlug, tid, source },
      show.sourceCount
    );
  let match = lookup();
  if (api && cached && match.needsRefresh) {
    const refreshed = await refreshShow(realm, api, showUuid, signal);
    if (cancelled()) return;
    // The live results include the new tapes. On failure only an explicit source is safe.
    match = refreshed
      ? lookup()
      : { sourceUuid: source ? match.sourceUuid : undefined, needsRefresh: false };
  }
  return {
    artist: performer,
    showUuid,
    sourceCount: show.sourceCount,
    sourceUuid: match.sourceUuid,
    trackUuid: match.trackUuid,
  };
}

export async function trackShareLink(
  realm: Realm,
  api: RelistenApiClient | null,
  track: SourceTrack
) {
  const { showUuid, sourceUuid } = track;
  const base = `https://relisten.net/${track.artist.slug}/${track.show.displayDate.replaceAll('-', '/')}`;
  const source = encodeUuidCatalogId(sourceUuid, 'source').slice('source_'.length);
  let path = exactTrackPath(track, source);
  if (!path && api) {
    await refreshShow(realm, api, showUuid);
    if (track.isValid() && !track.deletedAt && track.showUuid === showUuid) {
      path = exactTrackPath(track, source);
    }
  }
  if (path) return { exact: true, url: `${base}/${path}` };
  return { exact: false, url: `${base}?source=${source}` };
}
