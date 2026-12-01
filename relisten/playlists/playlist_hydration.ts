import { useIsFocused } from 'expo-router';
import { useEffect, useMemo, useRef } from 'react';
import Realm from 'realm';
import { refreshTrackNotes } from '@/relisten/playlists/guide/guide_rows';
import type { RelistenApiClient } from '@/relisten/api/client';
import type { CatalogReferenceResolution } from '@/relisten/api/catalog/resolve';
import { useRelistenApi } from '@/relisten/api/context';
import {
  MAX_REFERENCES_PER_REQUEST,
  resolveCatalogBatch,
} from '@/relisten/realm/catalog_resolution';
import { PlaylistTrackAvailability } from '@/relisten/realm/models/playlists/playlist';
import { useRealm } from '@/relisten/realm/schema';
import type { PlaylistRowGroup } from '@/relisten/playlists/playlist_hooks';
import { log } from '@/relisten/util/logging';

const logger = log.extend('playlist-catalog');

/**
 * Asks the catalog about tracks and records what it says. Returned metadata is
 * upserted; recordings reported `unavailable` or `retired` are remembered so the
 * playlist can label and skip them. Nothing is ever removed from a playlist, and
 * a failed request changes nothing. Returns each track's availability.
 */
export async function resolvePlaylistTracks(
  realm: Realm,
  catalogApi: RelistenApiClient,
  trackIds: string[]
): Promise<Map<string, CatalogReferenceResolution['availability']>> {
  const availability = new Map<string, CatalogReferenceResolution['availability']>();
  const unique = [...new Set(trackIds)];

  for (let offset = 0; offset < unique.length; offset += MAX_REFERENCES_PER_REQUEST) {
    const batch = unique
      .slice(offset, offset + MAX_REFERENCES_PER_REQUEST)
      .map((id) => ({ kind: 'track' as const, id, scheme: 'v4' as const }));
    try {
      await resolveCatalogBatch(realm, catalogApi, batch, {
        applyAlso: (references) => {
          const now = new Date();
          for (const reference of references) {
            availability.set(reference.id, reference.availability);
            recordAvailability(realm, reference, now);
          }
        },
      });
    } catch (error) {
      logger.warn(
        `Playlist tracks were not resolved: ${error instanceof Error ? error.name : 'unknown_error'}`
      );
    }
  }
  // Notes link bare timestamps only once their track's duration is known.
  refreshTrackNotes(realm, [...availability.keys()]);
  return availability;
}

/** Records the catalog's answer for a track and when it was given. */
function recordAvailability(realm: Realm, reference: CatalogReferenceResolution, now: Date) {
  switch (reference.availability) {
    case 'unavailable':
    case 'retired':
      realm.create(
        PlaylistTrackAvailability,
        { trackId: reference.id, status: 'unavailable', checkedAt: now },
        Realm.UpdateMode.Modified
      );
      return;
    case 'redirected':
      realm.create(
        PlaylistTrackAvailability,
        {
          trackId: reference.id,
          status: 'redirected',
          redirectTrackId: reference.target?.id,
          checkedAt: now,
        },
        Realm.UpdateMode.Modified
      );
      return;
    case 'available': {
      // Assigned field by field so a track that stopped redirecting loses its
      // old target; a partial update would leave it in place.
      const existing = realm.objectForPrimaryKey(PlaylistTrackAvailability, reference.id);
      if (existing) {
        existing.status = 'available';
        existing.redirectTrackId = undefined;
        existing.checkedAt = now;
      } else {
        realm.create(PlaylistTrackAvailability, {
          trackId: reference.id,
          status: 'available',
          checkedAt: now,
        });
      }
    }
  }
}

/** A track the catalog answered for this long ago is asked about again. */
export const RECHECK_AFTER_MS = 24 * 60 * 60 * 1000;

/**
 * How often one playlist is scanned for tracks due a re-check. Tracks are
 * re-checked daily, so scanning on every focus would only repeat the same
 * Realm read; this bounds it to once an hour per playlist per launch.
 */
const RESCAN_AFTER_MS = 60 * 60 * 1000;
const lastScanByPlaylist = new Map<string, number>();

/** Tracks never checked, or last checked at least `RECHECK_AFTER_MS` ago. */
export function staleTrackIds(
  trackIds: readonly string[],
  checkedAt: ReadonlyMap<string, Date>,
  now: number
): string[] {
  return trackIds.filter((trackId) => {
    const checked = checkedAt.get(trackId);
    return !checked || now - checked.getTime() >= RECHECK_AFTER_MS;
  });
}

/**
 * Keeps a playlist's tracks current with the catalog while its screen is
 * focused and online. Tracks this device hasn't seen load right away; tracks
 * it has are asked about again once a day, which picks up catalog fixes to
 * metadata and URLs. A request that fails is retried when the screen is next
 * focused or the device comes back online, never in a loop.
 */
export function usePlaylistHydration(
  playlistId: string,
  groups: PlaylistRowGroup[],
  online: boolean
) {
  const realm = useRealm();
  const { apiClient } = useRelistenApi();
  const focused = useIsFocused();
  const inFlight = useRef(new Set<string>());
  // Text blocks have no track; `loading` tracks are fetched by the first effect.
  // Deduplicated, since a track can appear in a playlist more than once.
  const loadedTrackIds = useMemo(
    () => [
      ...new Set(
        groups
          .flatMap((g) => g.entries)
          .flatMap((row) =>
            row.entry.trackId && row.status !== 'text' && row.status !== 'loading'
              ? [row.entry.trackId]
              : []
          )
      ),
    ],
    [groups]
  );

  useEffect(() => {
    if (!online || !focused) {
      return;
    }
    const missing = groups
      .flatMap((g) => g.entries)
      .flatMap((row) => (row.status === 'loading' && row.entry.trackId ? [row.entry.trackId] : []))
      .filter((trackId) => !inFlight.current.has(trackId));

    void resolveTracksOnce(realm, apiClient, inFlight.current, missing);
  }, [apiClient, focused, groups, online, playlistId, realm]);

  useEffect(() => {
    if (!online || !focused || loadedTrackIds.length === 0) {
      return;
    }
    const now = Date.now();
    if (now - (lastScanByPlaylist.get(playlistId) ?? 0) < RESCAN_AFTER_MS) {
      return;
    }
    lastScanByPlaylist.set(playlistId, now);

    // One indexed query for every track's last check, not a lookup per track.
    const checkedAt = new Map(
      [...realm.objects(PlaylistTrackAvailability).filtered('trackId IN $0', loadedTrackIds)].map(
        (row) => [row.trackId, row.checkedAt]
      )
    );
    const stale = staleTrackIds(loadedTrackIds, checkedAt, now).filter(
      (trackId) => !inFlight.current.has(trackId)
    );

    void resolveTracksOnce(realm, apiClient, inFlight.current, stale).then((answered) => {
      // A failed batch leaves tracks unanswered; scan again on the next focus.
      if (answered < stale.length) {
        lastScanByPlaylist.delete(playlistId);
      }
    });
  }, [apiClient, focused, loadedTrackIds, online, playlistId, realm]);
}

/**
 * Resolves tracks, marking them in flight meanwhile so a focus or update that
 * lands before the reply doesn't ask again. Resolves to how many the catalog
 * answered; a failed request answers none.
 */
async function resolveTracksOnce(
  realm: Realm,
  catalogApi: RelistenApiClient,
  inFlight: Set<string>,
  trackIds: string[]
): Promise<number> {
  if (trackIds.length === 0) {
    return 0;
  }

  trackIds.forEach((id) => inFlight.add(id));
  const availability = await resolvePlaylistTracks(realm, catalogApi, trackIds).catch(
    () => new Map()
  );
  trackIds.forEach((id) => inFlight.delete(id));

  return availability.size;
}
