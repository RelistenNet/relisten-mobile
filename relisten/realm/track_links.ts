import type Realm from 'realm';
import { encodeUuidCatalogId } from '@/relisten/api/catalog/identity';
import type { RelistenApiClient } from '@/relisten/api/client';
import type { LibraryIndex } from './library_index';
import type { SourceTrack } from './models/source_track';
import { exactTrackPath, resolveTrackLink, type TrackLink } from '@/relisten/util/track_link';
import { log } from '@/relisten/util/logging';
import { ensureCatalogArtistBySlug } from './catalog_artists';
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

export async function openTrackLink(
  realm: Realm,
  api: RelistenApiClient | null,
  { artistSlug, date, trackSlug, tid, source }: TrackLink & { artistSlug: string; date: string },
  { libraryIndex, signal }: { libraryIndex?: LibraryIndex; signal?: AbortSignal } = {}
) {
  const cancelled = () => signal?.aborted || realm.isClosed;
  const artist = await ensureCatalogArtistBySlug(realm, api, artistSlug);
  if (!artist || cancelled()) return;

  if (api && source && source.length !== 26 && /^\d+$/.test(source)) {
    const { data } = await api.resolveCatalogReferences([
      {
        kind: 'source',
        scheme: 'legacy_integer',
        id: source,
        artist_id: encodeUuidCatalogId(artist.uuid, 'artist'),
      },
    ]);
    if (cancelled()) return;
    // An unresolved integer must still restrict the search to that recording.
    source = data?.references[0]?.target?.id ?? source;
  }

  const cached = realm
    .objects(Show)
    .filtered('artistUuid == $0 && displayDate == $1 && deletedAt == nil', artist.uuid, date)[0];
  let show = cached;
  if (!cached) {
    if (!api) return;
    const { data, superseded } = await api.showWithSourcesOnDate(artist.uuid, date);
    if (!data || superseded || cancelled()) return;
    if (data.artist_id !== encodeUuidCatalogId(artist.uuid, 'artist')) return;
    show = upsertShowWithSources(realm, data);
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
    artist,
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
