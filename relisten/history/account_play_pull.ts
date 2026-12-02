import Realm from 'realm';
import { randomUUID } from 'expo-crypto';
import type { RelistenApiClient } from '@/relisten/api/client';
import type { CatalogReferenceResolution } from '@/relisten/api/catalog/resolve';
import {
  AccountsApiError,
  type AuthorizedAccountsApiClient,
} from '@/relisten/accounts/api/accounts_api_client';
import { StaleAccountScopeError } from '@/relisten/accounts/account_scope_store';
import {
  MAX_REFERENCES_PER_REQUEST,
  resolveCatalogBatch,
} from '@/relisten/realm/catalog_resolution';
import {
  PlaybackFlags,
  PlaybackHistoryEntry,
} from '@/relisten/realm/models/history/playback_history_entry';
import { AccountPlaySyncState } from '@/relisten/realm/models/history/account_play_sync';
import type { SourceTrack } from '@/relisten/realm/models/source_track';
import type { Artist } from '@/relisten/realm/models/artist';
import type { Show } from '@/relisten/realm/models/show';
import type { Source } from '@/relisten/realm/models/source';
import { parseUuidTypedId } from '@/relisten/util/typed_uuid_id';
import { accountPlayRoute } from '@/relisten/history/playback_route';

/**
 * Downloads the account's plays from `GET /v1/history/plays` into ordinary
 * history rows, so every reader sees plays from the account's other devices
 * and from Sonos. The server orders the feed by commit, so a cursor never
 * skips a play that arrives late. See
 * `docs/plans/active/2026-12-02-play-history-sync.md`, step 2.
 *
 * Each page is applied in one Realm write that also advances the cursor, so a
 * failure part way leaves the cursor at the last applied page. Plays already
 * on the device (by `playId`) and plays from before a Clear History are
 * skipped. A failed resolver request throws before the page is applied, so the
 * next pull asks again.
 *
 * A history row must link a stored track. Catalog tracks are never deleted on
 * the device (a removed one is tombstoned and kept), so a play of any track
 * this device has seen is stored. A play of a track it never stored, which the
 * catalog now reports unavailable, is skipped here; the account keeps it.
 */
export class AccountPlayPull {
  constructor(
    private readonly realm: Realm,
    private readonly accountsApi: AuthorizedAccountsApiClient,
    private readonly catalogApi: RelistenApiClient,
    private readonly now: () => Date = () => new Date()
  ) {}

  /**
   * Pulls every page for `userId`. Returns `yielded` when `otherWorkWaiting`
   * asks it to stop at a page boundary with more to fetch; the saved cursor
   * resumes it. Throws when a page can't be fetched or its tracks resolved, and
   * `StaleAccountScopeError` when the account changed.
   */
  async pull(
    userId: string,
    isCurrent: () => boolean,
    otherWorkWaiting: () => boolean
  ): Promise<'complete' | 'yielded'> {
    for (;;) {
      const page = await this.fetchPage(userId, isCurrent);
      const plays = this.unseenPlays(userId, page.plays);
      const tracks = await this.resolveTracks(
        plays.map((play) => play.track_id),
        isCurrent
      );
      this.applyPage(userId, page, plays, tracks, isCurrent);

      if (!page.has_more) {
        return 'complete';
      }
      await yieldToUi();
      if (otherWorkWaiting()) {
        return 'yielded';
      }
    }
  }

  /**
   * The next page after the saved cursor. When the server can't read the
   * cursor (a restored server, say), the feed replays once from the start;
   * the dedupe by play ID and the Clear History cutoff make that safe.
   */
  private async fetchPage(userId: string, isCurrent: () => boolean): Promise<PlayHistoryPage> {
    const cursor = this.syncState(userId)?.cursor;
    let page: PlayHistoryPage;
    try {
      page = await this.accountsApi.request<PlayHistoryPage>(pagePath(cursor));
    } catch (error) {
      if (!isExpiredCursor(error) || !cursor) {
        throw error;
      }
      this.write(isCurrent, () => {
        const state = this.ensureSyncState(userId);
        state.cursor = undefined;
        state.completedAt = undefined;
      });
      page = await this.accountsApi.request<PlayHistoryPage>(pagePath(undefined));
    }

    assertPage(page);
    return page;
  }

  /**
   * Stores a page's new plays and advances the cursor in one write, so a
   * failure leaves the cursor at the last page applied. A play with no stored
   * track (see the class comment) is skipped.
   */
  private applyPage(
    userId: string,
    page: PlayHistoryPage,
    plays: readonly AccountPlay[],
    tracks: Map<string, SourceTrack | null>,
    isCurrent: () => boolean
  ) {
    this.write(isCurrent, () => {
      // Checked again inside the write: the device may have stored these meanwhile.
      for (const play of this.unseenPlays(userId, plays)) {
        const track = tracks.get(play.track_id);
        if (track) {
          this.storePlay(userId, play, track);
        }
      }

      const state = this.ensureSyncState(userId);
      state.cursor = page.next_cursor;
      if (!page.has_more) {
        state.completedAt = this.now();
      }
    });
  }

  /** Plays this device doesn't have yet and that a Clear History didn't remove. */
  private unseenPlays(userId: string, plays: readonly AccountPlay[]) {
    const clearedBefore = this.syncState(userId)?.clearedBefore;
    const stored = new Set(
      this.realm
        .objects(PlaybackHistoryEntry)
        .filtered(
          'playId IN $0',
          plays.map((play) => play.play_id)
        )
        .map((entry) => entry.playId)
    );
    return plays.filter((play) => !isCleared(play, clearedBefore) && !stored.has(play.play_id));
  }

  /**
   * The stored track for each track ID, resolving the ones this device lacks.
   * A track the catalog reports gone maps to `null`; a resolver failure throws,
   * so the page isn't applied and the cursor stays put.
   */
  private async resolveTracks(
    trackIds: readonly string[],
    isCurrent: () => boolean
  ): Promise<Map<string, SourceTrack | null>> {
    const tracks = new Map<string, SourceTrack | null>();
    const missing: string[] = [];
    for (const trackId of new Set(trackIds)) {
      const track = this.storedTrack(trackId);
      if (track) {
        tracks.set(trackId, track);
      } else {
        missing.push(trackId);
      }
    }

    for (let offset = 0; offset < missing.length; offset += MAX_REFERENCES_PER_REQUEST) {
      const batch = missing
        .slice(offset, offset + MAX_REFERENCES_PER_REQUEST)
        .map((id) => ({ kind: 'track' as const, id, scheme: 'v4' as const }));
      const references = await resolveCatalogBatch(this.realm, this.catalogApi, batch, {
        isCurrent,
      });
      if (!references) {
        throw new StaleAccountScopeError();
      }
      for (const reference of references) {
        tracks.set(reference.id, this.storedTrack(resolvedTrackId(reference)));
      }
    }
    return tracks;
  }

  /** A stored track with everything a history row links to, or null. */
  private storedTrack(trackId: string | null): SourceTrack | null {
    const uuid = trackId ? parseUuidTypedId(trackId, 'track') : null;
    const track = uuid ? this.realm.objectForPrimaryKey<SourceTrack>('SourceTrack', uuid) : null;
    return track && this.parents(track) ? track : null;
  }

  private parents(track: SourceTrack) {
    // By model name, so this file doesn't load the catalog classes (and their imports).
    const artist = this.realm.objectForPrimaryKey<Artist>('Artist', track.artistUuid);
    const show = this.realm.objectForPrimaryKey<Show>('Show', track.showUuid);
    const source = this.realm.objectForPrimaryKey<Source>('Source', track.sourceUuid);
    return artist && show && source ? { artist, show, source } : null;
  }

  /** Creates the history row. Runs inside a write; skipped if the track lost a parent meanwhile. */
  private storePlay(userId: string, play: AccountPlay, track: SourceTrack) {
    const parents = this.parents(track);
    if (!parents) {
      return;
    }

    this.realm.create(PlaybackHistoryEntry, {
      uuid: randomUUID(),
      playbackFlags: play.offline ? PlaybackFlags.Offline : PlaybackFlags.Online,
      // Never uploaded: the account is where it came from.
      publishedAt: this.now(),
      destinationUserId: userId,
      playId: play.play_id,
      fromAccount: true,
      playlistId: play.playlist_id ?? undefined,
      playlistEntryId: play.playlist_entry_id ?? undefined,
      catalogDurationMs: play.catalog_duration_ms ?? undefined,
      createdAt: new Date(play.qualified_at),
      playbackStartedAt: new Date(play.started_at),
      routeAtQualification: accountPlayRoute(play.app_type),
      sourceTrack: track,
      ...parents,
    });
  }

  private syncState(userId: string) {
    return this.realm.objectForPrimaryKey(AccountPlaySyncState, userId);
  }

  private ensureSyncState(userId: string) {
    return this.syncState(userId) ?? this.realm.create(AccountPlaySyncState, { userId });
  }

  /** Writes only while the account that started the pull is still signed in. */
  private write(isCurrent: () => boolean, apply: () => void) {
    if (this.realm.isClosed || !isCurrent()) {
      throw new StaleAccountScopeError();
    }
    this.realm.write(() => {
      if (!isCurrent()) {
        throw new StaleAccountScopeError();
      }
      apply();
    });
  }
}

/** One play as `GET /v1/history/plays` returns it (`Relisten.Accounts.Contracts`, `play-history-page.v1.json`). */
export interface AccountPlay {
  play_id: string;
  track_id: string;
  qualified_at: string;
  started_at: string;
  app_type: number;
  offline: boolean;
  origin: 'live' | 'anonymous_import';
  playlist_id: string | null;
  playlist_entry_id: string | null;
  catalog_duration_ms: number | null;
}

export interface PlayHistoryPage {
  contract_version: 1;
  plays: AccountPlay[];
  next_cursor: string;
  has_more: boolean;
}

// Each page is applied in one Realm write on the JS thread. A quarter of the
// server's 1,000 cap keeps that write short enough not to stall the UI during a
// first download of a long history.
export const PLAY_HISTORY_PAGE_SIZE = 250;

function pagePath(cursor: string | undefined) {
  const query = `limit=${PLAY_HISTORY_PAGE_SIZE}`;
  return cursor
    ? `/v1/history/plays?${query}&after=${encodeURIComponent(cursor)}`
    : `/v1/history/plays?${query}`;
}

function assertPage(page: PlayHistoryPage) {
  if (
    page?.contract_version !== 1 ||
    !Array.isArray(page.plays) ||
    typeof page.next_cursor !== 'string' ||
    typeof page.has_more !== 'boolean'
  ) {
    throw new Error('The play history page is malformed.');
  }
}

function isExpiredCursor(error: unknown) {
  return (
    error instanceof AccountsApiError &&
    error.status === 410 &&
    error.code === 'sync_cursor_expired'
  );
}

function isCleared(play: AccountPlay, clearedBefore: Date | undefined) {
  return !!clearedBefore && new Date(play.qualified_at).getTime() <= clearedBefore.getTime();
}

function resolvedTrackId(reference: CatalogReferenceResolution) {
  if (reference.availability === 'available' || reference.availability === 'redirected') {
    return reference.target?.id ?? null;
  }
  return null;
}

function yieldToUi() {
  return new Promise<void>((resolve) => setTimeout(resolve, 0));
}
