import Realm from 'realm';
import { decodeUuidCatalogId, encodeUuidCatalogId } from '@/relisten/api/catalog/identity';
import type { RelistenApiClient } from '@/relisten/api/client';
import type {
  CatalogReferenceRequest,
  CatalogResolveResponse,
} from '@/relisten/api/catalog/resolve';
import { applyResolvedEntities } from '@/relisten/realm/catalog_apply';
import { validateResolverResponse } from '@/relisten/api/catalog/resolve_validation';
import { Artist } from '@/relisten/realm/models/artist';

/**
 * - `stored`: already in Realm and not deleted.
 * - `fetched`: stored now from the catalog.
 * - `unavailable`: the catalog has no such artist (missing, retired, or merged into another).
 * - `failed`: the request failed; nothing was stored, and a later call retries.
 */
export type ArtistFetchOutcome = 'stored' | 'fetched' | 'unavailable' | 'failed';

/** The catalog resolver's cap on references per request. */
const MAX_ARTISTS_PER_REQUEST = 500;

/**
 * The artist list holds only featured and listed artists, so an artist a show,
 * venue or search result names may not be stored. This stores every missing
 * artist through the resolver, in batches, and reports what happened to each.
 */
export async function ensureCatalogArtists(
  realm: Realm,
  api: RelistenApiClient,
  artistUuids: Iterable<string>
): Promise<Map<string, ArtistFetchOutcome>> {
  const outcomes = new Map<string, ArtistFetchOutcome>();
  const missing: string[] = [];
  for (const uuid of artistUuids) {
    if (outcomes.has(uuid)) {
      continue;
    }

    if (isStored(realm, uuid)) {
      outcomes.set(uuid, 'stored');
    } else {
      outcomes.set(uuid, 'failed');
      missing.push(uuid);
    }
  }

  for (let start = 0; start < missing.length; start += MAX_ARTISTS_PER_REQUEST) {
    const batch = missing.slice(start, start + MAX_ARTISTS_PER_REQUEST);
    const answers = await fetchArtistBatch(realm, api, batch);
    for (const [uuid, outcome] of answers) {
      outcomes.set(uuid, outcome);
    }
  }

  return outcomes;
}

/** For screens that can't show anything without their artist. */
export async function ensureCatalogArtist(
  realm: Realm,
  api: RelistenApiClient,
  artistUuid: string
) {
  const outcome = (await ensureCatalogArtists(realm, api, [artistUuid])).get(artistUuid);
  if (!isAvailable(outcome)) {
    throw new Error(`Artist ${artistUuid} is ${outcome}.`);
  }
}

/** How a screen names its artist: by UUID, or by slug from a web link. */
export type ArtistLookup = { uuid: string } | { slug: string };

export function artistReference(lookup: ArtistLookup): CatalogReferenceRequest {
  return 'uuid' in lookup
    ? { kind: 'artist', scheme: 'v4', id: encodeUuidCatalogId(lookup.uuid, 'artist') }
    : { kind: 'artist', scheme: 'legacy_slug', id: lookup.slug };
}

/**
 * The artist a web link names, stored if needed. Returns null when the
 * catalog has no artist with that slug; throws when the request fails.
 */
export async function ensureCatalogArtistBySlug(
  realm: Realm,
  api: RelistenApiClient | null,
  slug: string
): Promise<Artist | null> {
  const stored = realm.objects(Artist).filtered('slug == $0 && deletedAt == nil', slug)[0];
  if (stored || !api) return stored ?? null;

  const request = [artistReference({ slug })];
  const response = await api.resolveCatalogReferences(request);
  if (response.error || !response.data) {
    throw new Error(`Couldn't look up artist ${slug}.`);
  }

  validateResolverResponse(request, response.data);
  const target = response.data.references[0].target;
  if (!target || realm.isClosed) {
    return null;
  }

  realm.write(() => applyResolvedEntities(realm, response.data!.entities));
  return realm.objectForPrimaryKey(Artist, decodeUuidCatalogId(target.id, 'artist'));
}

/**
 * Stores the artists that `rows` name and returns the rows whose artist is
 * stored. Rows of an unavailable artist are dropped, so one missing artist
 * doesn't hide a whole feed. Throws when any artist couldn't be checked, so
 * the caller's request fails and is retried rather than silently shrinking.
 */
export async function keepRowsWithStoredArtists<T extends { artist_id: string }>(
  realm: Realm,
  api: RelistenApiClient,
  rows: T[]
): Promise<T[]> {
  const unavailable = await unavailableArtistIds(
    realm,
    api,
    rows.map((row) => row.artist_id)
  );
  return unavailable.size === 0 ? rows : rows.filter((row) => !unavailable.has(row.artist_id));
}

type Entities = CatalogResolveResponse['entities'];

/** Every entity kind whose rows name the artist they belong to. */
const ARTIST_OWNED_KINDS = [
  'years',
  'tours',
  'imported_venues',
  'imported_songs',
  'artist_venues',
  'shows',
  'sources',
  'source_sets',
  'tracks',
  'songs',
] as const satisfies readonly (keyof Entities)[];

/**
 * Resolver responses omit artists the device may already hold. Stores the
 * missing ones, then drops the rows of any artist the catalog reports
 * unavailable and reports the references that targeted them as unavailable,
 * so the rest of the batch still applies.
 */
export async function withResolverArtists(
  realm: Realm,
  api: RelistenApiClient,
  response: CatalogResolveResponse
): Promise<CatalogResolveResponse> {
  const { entities, references } = response;
  const included = new Set<string>(entities.artists.map((artist) => artist.id));
  const named = ARTIST_OWNED_KINDS.flatMap((kind) =>
    (entities[kind] as { artist_id: string }[]).map((row) => row.artist_id)
  ).filter((id) => !included.has(id));
  const unavailable = await unavailableArtistIds(realm, api, named);
  if (unavailable.size === 0) {
    return response;
  }

  const kept = { ...entities };
  const dropped = new Set<string>();
  for (const kind of ARTIST_OWNED_KINDS) {
    const rows = entities[kind] as { id: string; artist_id: string }[];
    (kept[kind] as typeof rows) = rows.filter((row) => {
      if (unavailable.has(row.artist_id)) {
        dropped.add(row.id);
        return false;
      }

      return true;
    });
  }

  // A reference's artist_id echoes the request's artist scope, which track
  // and show requests leave null, so match on the dropped target instead.
  return {
    entities: kept,
    references: references.map((reference) =>
      reference.target && dropped.has(reference.target.id)
        ? { ...reference, availability: 'unavailable', target: null, reason: 'artist_unavailable' }
        : reference
    ),
  };
}

async function unavailableArtistIds(realm: Realm, api: RelistenApiClient, artistIds: string[]) {
  const outcomes = await ensureCatalogArtists(
    realm,
    api,
    artistIds.map((id) => decodeUuidCatalogId(id, 'artist'))
  );
  const unavailable = new Set<string>();
  for (const [uuid, outcome] of outcomes) {
    if (outcome === 'failed') {
      throw new Error(`Couldn't load artist ${uuid}.`);
    }

    if (outcome === 'unavailable') {
      unavailable.add(encodeUuidCatalogId(uuid, 'artist'));
    }
  }

  return unavailable;
}

async function fetchArtistBatch(
  realm: Realm,
  api: RelistenApiClient,
  artistUuids: string[]
): Promise<Map<string, ArtistFetchOutcome>> {
  const request: CatalogReferenceRequest[] = artistUuids.map((uuid) => ({
    kind: 'artist',
    scheme: 'v4',
    id: encodeUuidCatalogId(uuid, 'artist'),
  }));
  const failed = () => new Map(artistUuids.map((uuid) => [uuid, 'failed' as const]));
  const response = await api.resolveCatalogReferences(request);
  if (response.error || !response.data || realm.isClosed) {
    return failed();
  }

  // A malformed reply or one that fails to apply fails only this batch, so
  // later batches still run and this one is retried next time.
  try {
    validateResolverResponse(request, response.data);
    realm.write(() => applyResolvedEntities(realm, response.data!.entities));
  } catch {
    return failed();
  }

  // An artist the catalog answered but didn't return as stored is gone: unavailable,
  // retired, or redirected to another ID that rows naming this one predate.
  return new Map(
    artistUuids.map((uuid) => [uuid, isStored(realm, uuid) ? 'fetched' : 'unavailable'])
  );
}

function isStored(realm: Realm, uuid: string) {
  const artist = realm.isClosed ? null : realm.objectForPrimaryKey(Artist, uuid);
  return artist != null && artist.deletedAt == null;
}

function isAvailable(outcome: ArtistFetchOutcome | undefined) {
  return outcome === 'stored' || outcome === 'fetched';
}
