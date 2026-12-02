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
import {
  AccountPlaySyncState,
  PendingAccountPlay,
} from '@/relisten/realm/models/history/account_play_sync';
import type { SourceTrack } from '@/relisten/realm/models/source_track';
import type { Artist } from '@/relisten/realm/models/artist';
import type { Show } from '@/relisten/realm/models/show';
import type { Source } from '@/relisten/realm/models/source';
import { parseUuidTypedId } from '@/relisten/util/typed_uuid_id';
import { log } from '@/relisten/util/logging';

const logger = log.extend('account-play-pull');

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
 * skipped. A play whose track the catalog can't supply waits in
 * `PendingAccountPlay` and is retried after 30 days. A failed resolver request
 * throws before the page is applied, so the next pull asks again.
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
    await this.retryPendingPlays(userId, isCurrent);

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
   * failure leaves the cursor at the last page applied. A play whose track the
   * catalog can't supply waits in `PendingAccountPlay`.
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
        if (!track || !this.storePlay(userId, play, track)) {
          this.storePending(userId, play);
        }
      }

      const state = this.ensureSyncState(userId);
      state.cursor = page.next_cursor;
      if (!page.has_more) {
        state.completedAt = this.now();
      }
    });
  }

  /**
   * Pending plays whose next attempt is due, at most one resolver request's
   * worth per pull. A failure here is logged and doesn't stop new pages; the
   * plays stay pending for the next pull.
   */
  private async retryPendingPlays(userId: string, isCurrent: () => boolean) {
    try {
      await this.resolvePendingPlays(userId, isCurrent);
    } catch (error) {
      if (error instanceof StaleAccountScopeError) {
        throw error;
      }
      logger.warn(`Pending plays not retried: ${error instanceof Error ? error.name : 'unknown'}`);
    }
  }

  private async resolvePendingPlays(userId: string, isCurrent: () => boolean) {
    const due = this.realm
      .objects(PendingAccountPlay)
      .filtered('userId == $0 AND nextAttemptAt <= $1', userId, this.now())
      .slice(0, MAX_REFERENCES_PER_REQUEST)
      .map((pending) => ({ key: pending.key, play: pendingAsPlay(pending) }));
    if (due.length === 0) {
      return;
    }

    const tracks = await this.resolveTracks(
      due.map(({ play }) => play.track_id),
      isCurrent
    );
    this.write(isCurrent, () => {
      const clearedBefore = this.syncState(userId)?.clearedBefore;
      const stored = this.storedPlayIds(due.map(({ play }) => play));
      for (const { key, play } of due) {
        const pending = this.realm.objectForPrimaryKey(PendingAccountPlay, key);
        if (!pending) {
          continue;
        }
        const track = tracks.get(play.track_id);
        if (isCleared(play, clearedBefore) || stored.has(play.play_id)) {
          this.realm.delete(pending);
        } else if (track && this.storePlay(userId, play, track)) {
          this.realm.delete(pending);
        } else {
          pending.nextAttemptAt = nextAttempt(this.now());
        }
      }
    });
  }

  /** Plays this device doesn't have yet and that a Clear History didn't remove. */
  private unseenPlays(userId: string, plays: readonly AccountPlay[]) {
    const clearedBefore = this.syncState(userId)?.clearedBefore;
    const stored = this.storedPlayIds(plays);
    const pending = new Set(
      this.realm
        .objects(PendingAccountPlay)
        .filtered(
          'key IN $0',
          plays.map((play) => pendingKey(userId, play))
        )
        .map((row) => row.key)
    );
    return plays.filter(
      (play) =>
        !isCleared(play, clearedBefore) &&
        !stored.has(play.play_id) &&
        !pending.has(pendingKey(userId, play))
    );
  }

  /** Which of these plays already have a history row, in one indexed query. */
  private storedPlayIds(plays: readonly AccountPlay[]) {
    return new Set(
      this.realm
        .objects(PlaybackHistoryEntry)
        .filtered(
          'playId IN $0',
          plays.map((play) => play.play_id)
        )
        .map((entry) => entry.playId)
    );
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

  /** Creates the history row. Runs inside a write; false if the track lost a parent meanwhile. */
  private storePlay(userId: string, play: AccountPlay, track: SourceTrack) {
    const parents = this.parents(track);
    if (!parents) {
      return false;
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
      sourceTrack: track,
      ...parents,
    });
    return true;
  }

  /** Runs inside a write. */
  private storePending(userId: string, play: AccountPlay) {
    this.realm.create(
      PendingAccountPlay,
      {
        key: pendingKey(userId, play),
        userId,
        playId: play.play_id,
        trackId: play.track_id,
        qualifiedAt: new Date(play.qualified_at),
        startedAt: new Date(play.started_at),
        appType: play.app_type,
        offline: play.offline,
        playlistId: play.playlist_id ?? undefined,
        playlistEntryId: play.playlist_entry_id ?? undefined,
        catalogDurationMs: play.catalog_duration_ms ?? undefined,
        nextAttemptAt: nextAttempt(this.now()),
      },
      Realm.UpdateMode.Modified
    );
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
// A failed resolver request throws and leaves the cursor in place, so a pending
// play is one the catalog answered without a usable track. Like Rewind's track
// outcomes, it is asked about again after 30 days.
const RETRY_UNAVAILABLE_TRACK_MS = 30 * 24 * 60 * 60 * 1000;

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

function pendingKey(userId: string, play: AccountPlay) {
  return `${userId} ${play.play_id} ${play.qualified_at}`;
}

function nextAttempt(now: Date) {
  return new Date(now.getTime() + RETRY_UNAVAILABLE_TRACK_MS);
}

function resolvedTrackId(reference: CatalogReferenceResolution) {
  if (reference.availability === 'available' || reference.availability === 'redirected') {
    return reference.target?.id ?? null;
  }
  return null;
}

function pendingAsPlay(pending: PendingAccountPlay): AccountPlay {
  return {
    play_id: pending.playId,
    track_id: pending.trackId,
    qualified_at: pending.qualifiedAt.toISOString(),
    started_at: pending.startedAt.toISOString(),
    app_type: pending.appType,
    offline: pending.offline,
    origin: 'live',
    playlist_id: pending.playlistId ?? null,
    playlist_entry_id: pending.playlistEntryId ?? null,
    catalog_duration_ms: pending.catalogDurationMs ?? null,
  };
}

function yieldToUi() {
  return new Promise<void>((resolve) => setTimeout(resolve, 0));
}
