import { CatalogIdentity, CatalogRedirect } from '@/relisten/realm/catalog_identity';
import type { FavoriteRepository } from './favorite_repository';
import {
  FavoriteTargetKind,
  isFavoriteTargetKind,
} from '@/relisten/realm/models/library/favorite_catalog_type';
import { isPostgresUuid } from '@/relisten/util/postgres_uuid';
import {
  formatUuidTypedId,
  isUuidV7TypedId,
  parseUuidTypedId,
} from '@/relisten/util/typed_uuid_id';

/** Favorite controls use the same key as the local row. */
export interface FavoriteCatalogTarget {
  targetKind: FavoriteTargetKind;
  catalogId: string;
}

/** Incoming memberships can have kinds this build cannot create or display yet. */
export interface StoredFavoriteTarget {
  kind: string;
  id: string;
}

export interface FavoriteTarget extends StoredFavoriteTarget {
  kind: FavoriteTargetKind;
}

export type V3FavoriteCatalogType =
  | 'artist'
  | 'show'
  | 'source'
  | 'source_track'
  | 'song'
  | 'tour'
  | 'venue';

export interface V3FavoriteCatalogReference {
  catalog_type: V3FavoriteCatalogType;
  catalog_uuid: string;
}

const V3_TYPE_BY_TARGET_KIND = {
  artist: 'artist',
  show: 'show',
  source: 'source',
  track: 'source_track',
  imported_song: 'song',
  imported_venue: 'venue',
  tour: 'tour',
} as const satisfies Partial<Record<FavoriteTargetKind, V3FavoriteCatalogType>>;

export type CatalogFavoriteTargetKind = keyof typeof V3_TYPE_BY_TARGET_KIND;

const TARGET_KIND_BY_V3_TYPE: Record<V3FavoriteCatalogType, CatalogFavoriteTargetKind> = {
  artist: 'artist',
  show: 'show',
  source: 'source',
  source_track: 'track',
  song: 'imported_song',
  venue: 'imported_venue',
  tour: 'tour',
};

export function favoriteTargetForCatalogUuid(
  kind: CatalogFavoriteTargetKind,
  catalogUuid: string
): FavoriteTarget {
  return { kind, id: formatUuidTypedId(kind, catalogUuid) };
}

/**
 * Legacy Realm rows use raw UUIDs. Other favorites already use their public IDs.
 */
export function favoriteTargetForCatalogId(
  kind: FavoriteTargetKind,
  catalogId: string
): FavoriteTarget {
  if (!isCatalogFavoriteTargetKind(kind)) {
    const target = { kind, id: catalogId };
    if (!isFavoriteTarget(target)) {
      throw new Error(`Expected a ${kind} ID.`);
    }
    return target;
  }

  return favoriteTargetForCatalogUuid(kind, catalogId);
}

export function favoriteTargetForCatalogReference(
  reference: V3FavoriteCatalogReference
): FavoriteTarget {
  return favoriteTargetForCatalogUuid(
    TARGET_KIND_BY_V3_TYPE[reference.catalog_type],
    reference.catalog_uuid
  );
}

/** Returns null for targets outside the v3 catalog and malformed imported IDs. */
export function catalogReferenceForFavoriteTarget(
  target: FavoriteTarget
): V3FavoriteCatalogReference | null {
  if (!isCatalogFavoriteTargetKind(target.kind)) {
    return null;
  }

  const catalogUuid = parseUuidTypedId(target.id, target.kind);
  if (!catalogUuid || !isPostgresUuid(catalogUuid)) {
    return null;
  }

  return {
    catalog_type: V3_TYPE_BY_TARGET_KIND[target.kind],
    catalog_uuid: catalogUuid,
  };
}

/** Returns the ID used by the matching local Realm model without requiring v3 resolution. */
export function catalogIdForFavoriteTarget(target: FavoriteTarget): string | null {
  if (!isCatalogFavoriteTargetKind(target.kind)) {
    return isFavoriteTarget(target) ? target.id : null;
  }

  return catalogReferenceForFavoriteTarget(target)?.catalog_uuid ?? null;
}

export function isFavoriteTarget(value: unknown): value is FavoriteTarget {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const candidate = value as { kind?: unknown; id?: unknown };
  if (
    typeof candidate.kind !== 'string' ||
    !isFavoriteTargetKind(candidate.kind) ||
    typeof candidate.id !== 'string'
  ) {
    return false;
  }

  if (candidate.kind === 'collection') {
    return isPostgresUuid(parseUuidTypedId(candidate.id, 'collection'));
  }
  if (candidate.kind === 'playlist') {
    return isUuidV7TypedId(candidate.id, 'playlist');
  }
  if (candidate.kind === 'song' || candidate.kind === 'venue') {
    return isShortTargetId(candidate.id, candidate.kind);
  }

  return catalogReferenceForFavoriteTarget({ kind: candidate.kind, id: candidate.id }) !== null;
}

export function favoriteTargetKey(target: StoredFavoriteTarget) {
  return JSON.stringify([target.kind, target.id]);
}

function isCatalogFavoriteTargetKind(kind: FavoriteTargetKind): kind is CatalogFavoriteTargetKind {
  return Object.hasOwn(V3_TYPE_BY_TARGET_KIND, kind);
}

function isShortTargetId(value: string, expectedKind: 'song' | 'venue') {
  const suffix = value.startsWith(`${expectedKind}_`) ? value.slice(expectedKind.length + 1) : '';
  return suffix.length === 8 && /^[0-9a-hjkmnp-tv-z]+$/.test(suffix);
}

/** Removing a survivor removes the current account's saved aliases without rewriting their IDs. */
export function setCatalogFavorite(
  repository: FavoriteRepository,
  kind: FavoriteTargetKind,
  id: string,
  present: boolean
) {
  const capture = repository.captureScope();
  const identity = new CatalogIdentity(repository.realm.objects(CatalogRedirect));
  const displayId = identity.resolve(id);
  const saved = [];
  for (const favorite of repository.activeFavorites(capture.scopeId)) {
    if (favorite.targetKind !== kind) continue;
    const target = { kind: favorite.targetKind, id: favorite.targetId };
    const catalogId = catalogIdForFavoriteTarget(target);
    if (catalogId && identity.resolve(catalogId) === displayId) saved.push(target);
  }
  if (saved.length === 0) {
    repository.setFavorite(
      { ...favoriteTargetForCatalogId(kind, displayId), isFavorite: present },
      { capture }
    );
  } else if (!present) {
    repository.setFavorites(
      saved.map((target) => ({ ...target, isFavorite: false })),
      { capture }
    );
  }
}
