import Realm from 'realm';
import type { RelistenApiClient } from '@/relisten/api/client';
import type {
  CatalogReferenceRequest,
  CatalogReferenceResolution,
  CatalogResolveResponse,
} from '@/relisten/api/catalog/resolve';
import { applyResolvedEntities, trackHasAudio } from '@/relisten/realm/catalog_apply';
import { applyCatalogResolutions } from '@/relisten/realm/catalog_identity';
import { withResolverArtists } from '@/relisten/realm/catalog_artists';
import { CatalogResolverRequestError } from '@/relisten/api/catalog/resolver_error';

/** The catalog resolver's cap on references per request. */
export const MAX_REFERENCES_PER_REQUEST = 500;

/**
 * Resolves one batch of catalog references (at most `MAX_REFERENCES_PER_REQUEST`)
 * and stores what the catalog returned: entity metadata and identity redirects,
 * plus whatever `applyAlso` records, all in one write.
 *
 * A track the catalog reports `available` but without audio is not stored, and
 * its reference reaches `applyAlso` and the caller as `unavailable`, so one
 * such track can't fail the batch. See `withoutSilentTracks`. Rows of an
 * artist the catalog reports unavailable are dropped the same way; see
 * `withResolverArtists`.
 *
 * The reply must answer exactly the requested references, in order, or nothing
 * is written. `checkBeforeApply` sees the validated reply before anything
 * reaches Realm and can refuse it by throwing; nothing is written then.
 * `isCurrent` is checked after the network calls; when it returns false (the
 * realm closed or the account changed) nothing is written and the result is
 * undefined. Request and validation failures throw.
 */
export async function resolveCatalogBatch(
  realm: Realm,
  catalogApi: RelistenApiClient,
  batch: CatalogReferenceRequest[],
  options: {
    isCurrent?: () => boolean;
    checkBeforeApply?: (response: CatalogResolveResponse) => void;
    applyAlso?: (references: CatalogReferenceResolution[]) => void;
  } = {}
): Promise<CatalogReferenceResolution[] | undefined> {
  const response = await catalogApi.resolveCatalogReferences(batch);
  if (response.error || !response.data) {
    throw new CatalogResolverRequestError(response.error?.httpError?.status, {
      cause: response.error?.error,
    });
  }
  validateResolverResponse(batch, response.data);
  options.checkBeforeApply?.(response.data);

  const { entities, references } = await withResolverArtists(
    realm,
    catalogApi,
    withoutSilentTracks(response.data)
  );
  if (realm.isClosed || (options.isCurrent && !options.isCurrent())) {
    return undefined;
  }

  realm.write(() => {
    applyResolvedEntities(realm, entities);
    applyCatalogResolutions(realm, references);
    options.applyAlso?.(references);
  });
  return references;
}

/**
 * The catalog can answer `available` for a track with neither an MP3 nor a
 * FLAC URL (it also sends `playable: false`), but Realm only stores tracks
 * that have audio (see `trackHasAudio`). Such a track's entity is dropped and
 * its reference becomes `unavailable`, so playlists label and skip it and
 * Sonos treats it as gone, the same as a withdrawn track. A copy stored earlier is left as it was, as
 * it is for any other unavailable track. Once the audio returns, the next
 * resolve stores the track as usual.
 */
function withoutSilentTracks(response: CatalogResolveResponse): CatalogResolveResponse {
  const silentIds = new Set<string>(
    response.entities.tracks.filter((track) => !trackHasAudio(track)).map((track) => track.id)
  );
  if (silentIds.size === 0) {
    return response;
  }

  return {
    entities: {
      ...response.entities,
      tracks: response.entities.tracks.filter((track) => !silentIds.has(track.id)),
    },
    references: response.references.map((reference) =>
      reference.kind === 'track' && reference.target && silentIds.has(reference.target.id)
        ? { ...reference, availability: 'unavailable', target: null, reason: 'no_audio' }
        : reference
    ),
  };
}

export function validateResolverResponse(
  request: CatalogReferenceRequest[],
  response: CatalogResolveResponse
) {
  if (response.references.length !== request.length) {
    throw new Error('Catalog resolver omitted requested references.');
  }

  for (let index = 0; index < request.length; index++) {
    const expected = request[index];
    const actual = response.references[index];
    if (actual.scheme !== 'v4' || actual.id !== expected.id || actual.kind !== expected.kind) {
      throw new Error('Catalog resolver returned an unexpected reference.');
    }

    if (actual.availability === 'available' || actual.availability === 'redirected') {
      if (actual.target?.kind !== actual.kind || typeof actual.target.id !== 'string') {
        throw new Error('Catalog resolver returned an invalid target.');
      }
    } else if (actual.availability !== 'unavailable' && actual.availability !== 'retired') {
      throw new Error('Catalog resolver returned an unknown availability.');
    }
  }
}
