import Realm from 'realm';
import type { RelistenApiClient } from '@/relisten/api/client';
import type { CatalogReferenceResolution } from '@/relisten/api/catalog/resolve';
import { encodeUuidCatalogId } from '@/relisten/api/catalog/identity';
import { visibleHistory } from '@/relisten/history/visible_history';
import { CatalogResolverRequestError } from '@/relisten/api/catalog/resolver_error';
import {
  MAX_REFERENCES_PER_REQUEST,
  resolveCatalogBatch,
} from '@/relisten/realm/catalog_resolution';
import { RewindTrackOutcome } from '@/relisten/realm/models/rewind/rewind_track_outcome';
import { parseUuidTypedId } from '@/relisten/util/typed_uuid_id';
import { rewindYearRange } from '@/relisten/rewind/rewind_year';

const REQUEST_TIMEOUT_MS = 20_000;
const BUDGET_MS = 120_000;
const RECHECK_AFTER_MS = 30 * 24 * 60 * 60 * 1000;

export interface RewindPreparation {
  /** Tracks that needed song and venue data and weren't checked recently. */
  candidates: number;
  resolved: number;
  unavailable: number;
  failed: number;
  /** The catalog asked us to back off, or the time budget ran out. */
  stoppedEarly: boolean;
}

export interface PrepareRewindOptions {
  owner: string | null;
  year: number;
  /** False in Always Offline mode or with no network: nothing is requested. */
  online: boolean;
  onProgress?: (done: number, total: number) => void;
  isCancelled?: () => boolean;
  now?: () => Date;
  requestTimeoutMs?: number;
  budgetMs?: number;
}

/**
 * Fills in song and venue data for the year's played tracks that older builds
 * cached without it (`SourceTrack.normalization` and the show's canonical
 * venue exist only in the v4 catalog). Rewind computes with whatever is stored
 * afterward, so a partial run still produces a deck, with a coverage line on
 * the song cards.
 *
 * Requests go one at a time, each with a deadline, inside an overall budget.
 * A 429 or 503 stops the run. Each track's outcome is recorded so a track
 * that's gone upstream isn't requested on every open: `unavailable` (and a
 * resolved track that still has no normalization) is rechecked after 30 days,
 * `failed` on the next open.
 */
export async function prepareRewindHistory(
  realm: Realm,
  catalogApi: RelistenApiClient,
  options: PrepareRewindOptions
): Promise<RewindPreparation> {
  const now = options.now ?? (() => new Date());
  const result: RewindPreparation = {
    candidates: 0,
    resolved: 0,
    unavailable: 0,
    failed: 0,
    stoppedEarly: false,
  };
  if (!options.online) {
    return result;
  }

  const trackUuids = tracksNeedingCatalogData(realm, options.owner, options.year, now());
  result.candidates = trackUuids.length;
  options.onProgress?.(0, trackUuids.length);

  const deadline = now().getTime() + (options.budgetMs ?? BUDGET_MS);
  for (let offset = 0; offset < trackUuids.length; offset += MAX_REFERENCES_PER_REQUEST) {
    if (options.isCancelled?.() || realm.isClosed) {
      break;
    }
    if (now().getTime() >= deadline) {
      result.stoppedEarly = true;
      break;
    }

    const batch = trackUuids.slice(offset, offset + MAX_REFERENCES_PER_REQUEST);
    const outcome = await resolveBatch(
      realm,
      catalogApi,
      batch,
      now,
      options.requestTimeoutMs ?? REQUEST_TIMEOUT_MS
    );
    result.resolved += outcome.resolved;
    result.unavailable += outcome.unavailable;
    result.failed += outcome.failed;
    options.onProgress?.(Math.min(offset + batch.length, trackUuids.length), trackUuids.length);

    if (outcome.backOff) {
      result.stoppedEarly = true;
      break;
    }
  }

  return result;
}

/**
 * Distinct tracks behind the year's visible plays that have no normalization,
 * minus those whose last check is still fresh.
 */
export function tracksNeedingCatalogData(
  realm: Realm,
  owner: string | null,
  year: number,
  now: Date
): string[] {
  const { start, end } = rewindYearRange(year);
  const entries = visibleHistory(realm, owner).filtered(
    'playbackStartedAt >= $0 AND playbackStartedAt < $1 AND sourceTrack.normalization == null',
    start,
    end
  );

  const uuids = new Set<string>();
  for (const entry of entries) {
    const uuid = entry.sourceTrack?.uuid;
    if (uuid) {
      uuids.add(uuid);
    }
  }

  return [...uuids].filter((uuid) => !wasCheckedRecently(realm, uuid, now));
}

function wasCheckedRecently(realm: Realm, trackUuid: string, now: Date) {
  const outcome = realm.objectForPrimaryKey(RewindTrackOutcome, trackUuid);
  if (!outcome || outcome.outcome === 'failed') {
    return false;
  }
  return now.getTime() - outcome.checkedAt.getTime() < RECHECK_AFTER_MS;
}

interface BatchOutcome {
  resolved: number;
  unavailable: number;
  failed: number;
  backOff: boolean;
}

async function resolveBatch(
  realm: Realm,
  catalogApi: RelistenApiClient,
  trackUuids: string[],
  now: () => Date,
  timeoutMs: number
): Promise<BatchOutcome> {
  const outcome: BatchOutcome = { resolved: 0, unavailable: 0, failed: 0, backOff: false };
  // A reply that arrives after the deadline is dropped rather than written.
  let timedOut = false;
  const request = resolveCatalogBatch(
    realm,
    catalogApi,
    trackUuids.map((uuid) => ({
      kind: 'track',
      scheme: 'v4',
      id: encodeUuidCatalogId(uuid, 'track'),
    })),
    {
      isCurrent: () => !timedOut,
      applyAlso: (references) => {
        const checkedAt = now();
        for (const reference of references) {
          const recorded = recordOutcome(realm, reference, checkedAt);
          outcome[recorded] += 1;
        }
      },
    }
  );

  try {
    await withTimeout(request, timeoutMs, () => {
      timedOut = true;
    });
    return outcome;
  } catch (error) {
    const status = error instanceof CatalogResolverRequestError ? error.status : undefined;
    outcome.backOff = status === 429 || status === 503;
    if (!realm.isClosed) {
      const checkedAt = now();
      realm.write(() => {
        for (const trackUuid of trackUuids) {
          realm.create(
            RewindTrackOutcome,
            { trackUuid, outcome: 'failed', checkedAt },
            Realm.UpdateMode.Modified
          );
        }
      });
    }
    outcome.failed = trackUuids.length;
    return outcome;
  }
}

/** Runs inside the resolver's write. */
function recordOutcome(
  realm: Realm,
  reference: CatalogReferenceResolution,
  checkedAt: Date
): 'resolved' | 'unavailable' {
  const trackUuid = parseUuidTypedId(reference.id, 'track');
  const recorded =
    reference.availability === 'available' || reference.availability === 'redirected'
      ? 'resolved'
      : 'unavailable';
  if (trackUuid) {
    realm.create(
      RewindTrackOutcome,
      { trackUuid, outcome: recorded, checkedAt },
      Realm.UpdateMode.Modified
    );
  }
  return recorded;
}

async function withTimeout<T>(promise: Promise<T>, ms: number, onTimeout: () => void): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      onTimeout();
      reject(new Error('Catalog resolver request timed out.'));
    }, ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
    // The losing request may still reject later; nothing waits on it.
    promise.catch(() => undefined);
  }
}
