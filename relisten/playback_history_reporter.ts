import type { RelistenApiClient } from '@/relisten/api/client';
import Realm from 'realm';
import type { AuthorizedAccountsApiClient } from '@/relisten/accounts/api/accounts_api_client';
import {
  type AccountScopeSource,
  StaleAccountScopeError,
} from '@/relisten/accounts/account_scope_store';
import {
  PlaybackFlags,
  PlaybackHistoryEntry,
} from '@/relisten/realm/models/history/playback_history_entry';
import { log } from '@/relisten/util/logging';
import { CatalogHttpError } from '@/relisten/api/catalog/transport';
import { randomUUID } from 'expo-crypto';
import type { SourceTrack } from '@/relisten/realm/models/source_track';
import type { Artist } from '@/relisten/realm/models/artist';
import type { Show } from '@/relisten/realm/models/show';
import type { Source } from '@/relisten/realm/models/source';
import { createUuidV7TypedId } from '@/relisten/util/typed_uuid_id';
import { adoptUnownedPlays, waitingImports } from '@/relisten/history/play_history_rows';
import type { PlaybackRoute } from '@/relisten/history/playback_route';
import type { ListeningToken } from '@/relisten/history/listening_meter';
import {
  MAX_PLAYS_PER_BATCH,
  type PlayBatchResponse,
  playUploadOf,
} from '@/relisten/history/cloud_play_upload';

const logger = log.extend('playback-history-reporter');

const RETRY_DELAY_MS = 30 * 1000;

export interface PlaybackHistoryReportable {
  playbackFlags: PlaybackFlags;
  playbackStartedAt: Date;
  sourceTrack: SourceTrack;
  /** Set when the track was queued from a playlist. */
  playlistContext?: { playlistId: string; entryId: string };
  /** Where it was heard when it qualified. */
  route?: PlaybackRoute;
  /** The play's measured listening; the new row keeps `listenedSeconds` from it. */
  listening?: ListeningToken;
}

/** The signed-in account plays are saved to, if any. */
export interface PlayHistoryAccounts {
  scopes: AccountScopeSource;
  api: AuthorizedAccountsApiClient;
  /** The account most recently signed in on this device, which owns plays made signed out. */
  lastSignedInUserId: () => string | null;
}

/**
 * Records plays on the device and reports them. A play recorded while signed
 * in belongs to that account and is uploaded to it, in order, only while it is
 * the signed-in account; the account also counts it toward popularity. A play
 * recorded signed out is reported anonymously to `/live/play`, as before
 * accounts, and then imported into the account it belongs to (see `claimAcknowledgedPlays`).
 * Rows wait on the device until their destination has them, and a transient
 * failure is retried after 30 seconds while the network is up. A failure in
 * one destination doesn't hold back the other.
 */
export class PlaybackHistoryReporter {
  constructor(
    private apiClient: RelistenApiClient,
    private realm: Realm,
    private accounts?: PlayHistoryAccounts,
    private platform = 'ios'
  ) {}

  private retryTimer: ReturnType<typeof setTimeout> | undefined = undefined;
  private reportTimer: ReturnType<typeof setTimeout> | undefined = undefined;
  private networkAvailable = false;
  private reporting = false;
  private reportAgain = false;

  onNetworkAvailable() {
    clearTimeout(this.reportTimer);
    // Up to 15 seconds of jitter so devices coming online together don't stampede.
    this.reportTimer = setTimeout(() => void this.report(), Math.random() * 15 * 1000);
    this.networkAvailable = true;
  }

  onNetworkUnavailable() {
    clearTimeout(this.reportTimer);
    clearTimeout(this.retryTimer);
    this.reportTimer = undefined;
    this.retryTimer = undefined;
    this.networkAvailable = false;
  }

  /**
   * The signed-in account changed: signed-out plays with no owner yet become
   * its plays, and its waiting plays can go now. Rows only lack an owner when
   * no account was signed in on this device when they were recorded, so the
   * first account to sign in gets the device's earlier history.
   */
  onAccountChanged() {
    const userId = this.signedInUserId();
    if (userId) {
      this.realm.write(() => adoptUnownedPlays(this.realm, userId));
    }
    if (this.networkAvailable) {
      void this.report();
    }
  }

  recordPlayback(playback: PlaybackHistoryReportable): PlaybackHistoryEntry | undefined {
    const { sourceTrack } = playback;
    // By model name, so this file doesn't load the catalog classes (and their imports).
    const artist = this.realm.objectForPrimaryKey<Artist>('Artist', sourceTrack.artistUuid);
    const show = this.realm.objectForPrimaryKey<Show>('Show', sourceTrack.showUuid);
    const source = this.realm.objectForPrimaryKey<Source>('Source', sourceTrack.sourceUuid);

    if (!artist || !show || !source) {
      logger.warn(
        `Unable to record playback for sourceTrack=${sourceTrack.sourceUuid}. ` +
          `artist=${sourceTrack.artistUuid}, show=${sourceTrack.showUuid}, ` +
          `source=${sourceTrack.sourceUuid}`
      );
      return;
    }

    // The destination is fixed now; signing in or out later doesn't move the play.
    const capture = this.accounts?.scopes.capture();
    const userId = capture?.isAuthenticated ? (capture.userId ?? undefined) : undefined;
    // Signed out, the play still belongs to the account last signed in here.
    const intendedOwnerUserId = userId
      ? undefined
      : (this.accounts?.lastSignedInUserId() ?? undefined);
    const entry = this.realm.write(
      () =>
        new PlaybackHistoryEntry(this.realm, {
          uuid: randomUUID(),
          publishedAt: undefined,
          createdAt: new Date(),
          playbackFlags:
            playback.playbackFlags |
            (this.networkAvailable
              ? PlaybackFlags.NetworkAvailable
              : PlaybackFlags.NetworkUnavailable),
          playbackStartedAt: playback.playbackStartedAt,
          sourceTrack,
          artist,
          show,
          source,
          destinationUserId: userId,
          playId: userId ? createUuidV7TypedId('play') : undefined,
          intendedOwnerUserId,
          routeAtQualification: playback.route,
          playlistId: playback.playlistContext?.playlistId,
          playlistEntryId: playback.playlistContext?.entryId,
          catalogDurationMs:
            sourceTrack.duration && sourceTrack.duration > 0
              ? Math.round(sourceTrack.duration * 1000)
              : undefined,
        })
    );

    playback.listening?.bind((seconds) => this.writeListenedSeconds(entry, seconds));

    if (this.networkAvailable) {
      void this.report();
    }
    return entry;
  }

  /** Not uploaded; the row may have been cleared since the play started. */
  private writeListenedSeconds(entry: PlaybackHistoryEntry, seconds: number) {
    if (!entry.isValid() || entry.listenedSeconds === seconds) {
      return;
    }
    if (this.realm.isInTransaction) {
      entry.listenedSeconds = seconds;
      return;
    }
    this.realm.write(() => {
      entry.listenedSeconds = seconds;
    });
  }

  /** Sends every play waiting for a destination that can take it now. One run at a time. */
  async report() {
    if (this.reporting) {
      this.reportAgain = true;
      return;
    }
    this.reporting = true;
    clearTimeout(this.retryTimer);
    this.retryTimer = undefined;

    // Only the last pass decides: a clean pass after a failed one means nothing is waiting.
    let lastPassLeftWork = false;
    try {
      do {
        this.reportAgain = false;
        this.discardTracklessPlays();

        // Both destinations run every pass, so a failing account can't hold back anonymous plays.
        // Anonymous goes first so that plays it acknowledges are claimed and imported in this pass.
        const anonymousFinished = await this.attempt('anonymous', () =>
          this.reportAnonymousPlays()
        );
        const claimedFullBatch = this.claimAcknowledgedPlays();
        const accountFinished = await this.attempt('account', () => this.uploadAccountPlays());
        lastPassLeftWork = !accountFinished || !anonymousFinished;
        // A first sign-in can claim years of history; it goes a batch per pass.
        if (claimedFullBatch && accountFinished) {
          this.reportAgain = true;
        }
      } while (this.reportAgain);
    } finally {
      this.reporting = false;
    }

    // Offline, the next onNetworkAvailable reports instead.
    if (lastPassLeftWork && this.networkAvailable) {
      this.retryTimer = setTimeout(() => void this.report(), RETRY_DELAY_MS);
    }
  }

  /**
   * Sends one destination's waiting plays. False means it stopped on a failure
   * worth retrying; true covers sent, nothing to send, and refused for good.
   */
  private async attempt(destination: string, pass: () => Promise<void>): Promise<boolean> {
    try {
      await pass();
      return true;
    } catch (error) {
      logger.warn(
        `Reporting ${destination} plays failed: ${error instanceof Error ? error.message : error}`
      );
      return false;
    }
  }

  /**
   * A play whose track left the catalog can't be reported to either destination
   * or shown in history, so it is deleted rather than marked sent: it would
   * otherwise sit at the front of the queue forever.
   */
  private discardTracklessPlays() {
    const trackless = this.realm
      .objects(PlaybackHistoryEntry)
      .filtered('publishedAt == null AND sourceTrack == null');
    if (trackless.length > 0) {
      logger.warn(`Discarding ${trackless.length} unsent plays whose track no longer exists`);
      this.realm.write(() => this.realm.delete(trackless));
    }
  }

  /**
   * Gives the signed-in account the signed-out plays that belong to it, once
   * `/live/play` has them (so the import never adds a second popularity count).
   * A claimed row keeps `publishedAt`: every cleanup of unsent plays keys on its
   * absence, and a claimed play is history this device already reported.
   *
   * Claims one upload batch at a time, so a first sign-in with years of history
   * doesn't rewrite it all in one long write. Returns whether the batch was
   * full, meaning more may be waiting.
   */
  private claimAcknowledgedPlays(): boolean {
    const userId = this.signedInUserId();
    if (!userId) {
      return false;
    }
    const acknowledged = () =>
      this.realm
        .objects(PlaybackHistoryEntry)
        .filtered(
          'intendedOwnerUserId == $0 AND destinationUserId == null AND publishedAt != null ' +
            'AND sourceTrack != null AND importBlocked == false AND fromAccount == false',
          userId
        )
        .slice(0, MAX_PLAYS_PER_BATCH);
    if (acknowledged().length === 0) {
      return false;
    }

    let claimed = 0;
    this.realm.write(() => {
      // The account may have changed since the passes before this one.
      if (this.signedInUserId() !== userId) {
        return;
      }
      for (const entry of acknowledged()) {
        entry.destinationUserId = userId;
        entry.playId = createUuidV7TypedId('play');
        entry.uploadOrigin = 'anonymous_import';
        claimed += 1;
      }
    });
    return claimed === MAX_PLAYS_PER_BATCH;
  }

  /** Uploads the signed-in account's waiting plays, oldest first, in bounded batches. */
  private async uploadAccountPlays() {
    if (!this.accounts) {
      return;
    }
    const { scopes, api } = this.accounts;
    const capture = scopes.capture();
    if (!capture.isAuthenticated || !capture.userId) {
      return;
    }

    this.blockTracklessImports(capture.userId);
    for (;;) {
      const batch = this.nextAccountBatch(capture.userId);
      if (batch.length === 0) {
        return;
      }

      const rowIds = batch.map((entry) => entry.uuid);
      const plays = batch.map((entry) => playUploadOf(entry, this.platform));

      let response: PlayBatchResponse;
      try {
        response = await api.request<PlayBatchResponse>('/v1/history/plays:batch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ contract_version: 1, plays }),
        });
      } catch (error) {
        // The account changed mid-request: write nothing. The change starts another
        // report, which the running one picks up through reportAgain.
        if (error instanceof StaleAccountScopeError) {
          return;
        }
        // Any other failure keeps the plays waiting, including a 4xx for the
        // whole batch: the account reports a bad play in its per-play results,
        // so a whole-batch refusal means this client and the server disagree on
        // the contract (a client newer than the server, say), and the plays are
        // still good once they agree.
        throw error;
      }

      if (response?.results?.length !== plays.length) {
        throw new Error('The play upload response has no result for every play.');
      }

      // Every result status means the account is done with that play.
      this.markUploaded(rowIds);
    }
  }

  /**
   * Live plays first, oldest first, then imports, up to one batch. Each query
   * leads with an indexed field that matches only waiting rows, so a pass costs
   * the same however much history the account has.
   */
  private nextAccountBatch(userId: string): PlaybackHistoryEntry[] {
    const live = this.realm
      .objects(PlaybackHistoryEntry)
      .filtered('publishedAt == null AND destinationUserId == $0', userId)
      .sorted('createdAt')
      .slice(0, MAX_PLAYS_PER_BATCH);
    const room = MAX_PLAYS_PER_BATCH - live.length;
    if (room === 0) {
      return live;
    }
    return live.concat(waitingImports(this.realm, userId).sorted('createdAt').slice(0, room));
  }

  /** A claimed play whose track left the catalog can't be built into an upload; it stays local. */
  private blockTracklessImports(userId: string) {
    const trackless = waitingImports(this.realm, userId).filtered('sourceTrack == null');
    if (trackless.length > 0) {
      this.realm.write(() => {
        for (const entry of [...trackless]) {
          entry.importBlocked = true;
        }
      });
    }
  }

  private signedInUserId(): string | null {
    const capture = this.accounts?.scopes.capture();
    return capture?.isAuthenticated ? (capture.userId ?? null) : null;
  }

  /** Reports plays recorded signed out, one at a time, as before accounts. */
  private async reportAnonymousPlays() {
    const waiting = this.realm
      .objects(PlaybackHistoryEntry)
      .filtered('publishedAt == null AND destinationUserId == null')
      .sorted('createdAt')
      .map((entry) => ({ uuid: entry.uuid, trackUuid: entry.sourceTrack.uuid }));

    for (const { uuid, trackUuid } of waiting) {
      // History can be cleared while a request is out; a removed row is skipped.
      if (!this.realm.objectForPrimaryKey(PlaybackHistoryEntry, uuid)) {
        continue;
      }
      const response = await this.apiClient.recordPlayback(trackUuid);
      if (response.error && !isPermanentRefusal(response.error.error)) {
        throw new Error(`Reporting play ${uuid} failed.`);
      }
      // A play `/live/play` will never take (a track the catalog dropped) is done
      // too, like a `rejected` account play, so it can't hold back the plays behind it.
      this.markPublished([uuid]);
    }
  }

  private markPublished(rowIds: string[]) {
    const now = new Date();
    this.realm.write(() => {
      for (const id of rowIds) {
        const entry = this.realm.objectForPrimaryKey(PlaybackHistoryEntry, id);
        if (entry) {
          entry.publishedAt = now;
        }
      }
    });
  }

  /** The account has these plays: a live play is now published, an imported one imported. */
  private markUploaded(rowIds: string[]) {
    const now = new Date();
    this.realm.write(() => {
      for (const id of rowIds) {
        const entry = this.realm.objectForPrimaryKey(PlaybackHistoryEntry, id);
        if (!entry) {
          continue;
        }
        if (entry.uploadOrigin === 'anonymous_import') {
          entry.importedAt = now;
        } else {
          entry.publishedAt = now;
        }
      }
    });
  }
}

/** `/live/play` refused the play itself (404 unknown track, 422 malformed); retrying can't help. */
function isPermanentRefusal(error: Error | undefined) {
  return error instanceof CatalogHttpError && (error.status === 404 || error.status === 422);
}
