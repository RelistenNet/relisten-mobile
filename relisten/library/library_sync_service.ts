import {
  AccountsApiError,
  AuthorizedAccountsApiClient,
} from '@/relisten/accounts/api/accounts_api_client';
import { AccountScopeSnapshot, StaleAccountScopeError } from '@/relisten/accounts/account_context';
import {
  FavoriteAccountScopeCapture,
  FavoriteRepository,
  StaleFavoriteAccountScopeError,
} from '@/relisten/library/favorite_repository';
import { earliestFutureRetryAt } from '@/relisten/library/favorite_retry_schedule';
import { favoriteSyncFailure } from '@/relisten/library/favorite_sync_failure';
import { FavoriteSyncRunStateStore } from '@/relisten/library/favorite_sync_run_state_store';
import {
  FavoriteMutationTransport,
  FavoriteSyncAdapter,
} from '@/relisten/library/favorite_sync_adapter';
import {
  FavoriteLibraryChanges,
  FavoriteLibrarySnapshot,
  FavoriteMutationBatchRequest,
  FavoriteMutationBatchResponse,
} from '@/relisten/library/favorite_sync_contract';
import {
  FavoriteMutation,
  FavoriteMutationState,
  FavoriteSyncRunStatus,
} from '@/relisten/realm/models/library';
import { log } from '@/relisten/util/logging';
import { CatalogHttpError } from '@/relisten/api/catalog/transport';
import type { AccountPlayPull } from '@/relisten/history/account_play_pull';

const logger = log.extend('favorite-sync');

/**
 * One step of a library sync run: whether a trigger asked for it, and the
 * earliest it may run after a failure (or, for favorites, a mutation's backoff).
 */
interface SyncStep {
  requested: boolean;
  retryAt: number | undefined;
}
const RETRY_DELAY_MS = 30_000;

export interface LibrarySyncEnvironment {
  account: AccountScopeSnapshot;
  appIsActive: boolean;
  canMakeNetworkRequests: boolean;
}

const INITIAL_ENVIRONMENT: LibrarySyncEnvironment = {
  account: {
    scopeId: 'anonymous',
    userId: null,
    generation: 0,
    nativeSessionId: null,
    isAuthenticated: false,
  },
  appIsActive: false,
  canMakeNetworkRequests: false,
};

/**
 * Serializes the library sync loop independently of React renders: the
 * favorites pull-push-pull, then the play history pull. The durable outbox and
 * retry deadlines survive a Strict Mode effect restart; captured account
 * generations fence every response write.
 *
 * Each step keeps its own failure state and retry deadline. A run does the
 * steps that are due, so a favorites failure doesn't hold back play history
 * and a play history failure never marks favorites as needing attention. The
 * retry timer fires at the earliest deadline.
 */
export class LibrarySyncService {
  private readonly historyListeners = new Set<() => void>();
  private historyStatus: 'idle' | 'loading' | 'ready' | 'failed' = 'idle';
  readonly getHistoryStatus = () => this.historyStatus;
  readonly subscribeHistory = (listener: () => void) => {
    this.historyListeners.add(listener);
    return () => {
      this.historyListeners.delete(listener);
    };
  };

  private setHistoryStatus(status: LibrarySyncService['historyStatus']) {
    this.historyStatus = status;
    for (const listener of this.historyListeners) listener();
  }

  private readonly mutations;
  private environment = INITIAL_ENVIRONMENT;
  private started = false;
  private running = false;
  private rerunRequested = false;
  private runScheduled = false;
  private readonly favorites: SyncStep = { requested: false, retryAt: undefined };
  private readonly plays: SyncStep = { requested: false, retryAt: undefined };
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private retryTimerAt: number | undefined;
  private readonly runState: FavoriteSyncRunStateStore;

  constructor(
    private readonly repository: FavoriteRepository,
    private readonly adapter: FavoriteSyncAdapter,
    private readonly accountsApi: AuthorizedAccountsApiClient,
    private readonly playPull?: AccountPlayPull
  ) {
    this.mutations = repository.realm.objects(FavoriteMutation);
    this.runState = new FavoriteSyncRunStateStore(repository);
  }

  start = () => {
    if (this.started) {
      return;
    }

    this.started = true;
    this.mutations.addListener(this.handleOutboxChanged);
    this.requestRun(this.allSteps());
  };

  stop = () => {
    if (!this.started) {
      return;
    }

    this.started = false;
    this.setHistoryStatus('idle');
    this.mutations.removeListener(this.handleOutboxChanged);
    this.clearRetryTimer();
  };

  updateEnvironment(environment: LibrarySyncEnvironment) {
    const accountChanged =
      environment.account.scopeId !== this.environment.account.scopeId ||
      environment.account.generation !== this.environment.account.generation;
    const becameRunnable = !this.canRun(this.environment) && this.canRun(environment);
    this.environment = environment;

    if (accountChanged || !this.canRun(environment)) this.setHistoryStatus('idle');
    if (accountChanged || becameRunnable) {
      this.favorites.retryAt = undefined;
      this.plays.retryAt = undefined;
      this.clearRetryTimer();
    }
    if (accountChanged && environment.account.isAuthenticated) {
      this.runState.markInitialWaiting(environment.account);
    }
    this.requestRun(this.allSteps());
  }

  retryNow() {
    this.favorites.retryAt = undefined;
    this.plays.retryAt = undefined;
    this.clearRetryTimer();
    if (this.environment.account.isAuthenticated) {
      this.runState.update(this.environment.account, FavoriteSyncRunStatus.Waiting);
    }
    this.requestRun(this.allSteps());
  }

  /** Pulls the account's play history now, as when Recent Listening opens. Favorites aren't touched. */
  requestPlayHistoryPull() {
    if (!this.playPull || !this.started || !this.canRun(this.environment)) return;
    this.plays.retryAt = undefined;
    this.requestRun([this.plays]);
    return new Promise<void>((resolve) => {
      const unsubscribe = this.subscribeHistory(() => {
        if (this.historyStatus === 'loading') return;
        unsubscribe();
        resolve();
      });
    });
  }

  private readonly handleOutboxChanged = () => {
    this.requestRun([this.favorites]);
  };

  /**
   * Marks `steps` as wanted and starts a run if any wanted step is due. A
   * wanted step that is waiting out a failure stays wanted until its deadline.
   */
  private requestRun(steps: SyncStep[] = []) {
    for (const step of steps) {
      step.requested = true;
    }
    if (!this.started || !this.canRun(this.environment)) {
      return;
    }
    if (!this.anyStepReady()) {
      this.scheduleRetryTimer();
      return;
    }
    if (this.running) {
      this.rerunRequested = true;
      return;
    }
    if (this.runScheduled) {
      return;
    }

    this.runScheduled = true;
    queueMicrotask(() => {
      this.runScheduled = false;
      if (!this.started || !this.canRun(this.environment)) {
        return;
      }
      if (!this.anyStepReady()) {
        this.scheduleRetryTimer();
        return;
      }

      // Realm collection listeners may run before the transaction that woke
      // them has fully unwound. Starting on the next microtask prevents the
      // sync run's first status write from becoming a nested transaction.
      void this.run();
    });
  }

  private async run() {
    this.running = true;
    try {
      do {
        this.rerunRequested = false;
        const capture = this.repository.captureScope();
        if (!this.captureMatchesEnvironment(capture)) {
          return;
        }

        if (this.isReady(this.favorites)) {
          this.favorites.requested = false;
          await this.syncFavorites(capture);
        }
        // An account switch during the favorites step leaves the pull for the new account's run.
        if (this.playPull && this.isReady(this.plays) && this.captureMatchesEnvironment(capture)) {
          this.plays.requested = false;
          await this.pullPlayHistory(capture, this.playPull);
        }
      } while (this.rerunRequested && this.canRun(this.environment) && this.anyStepReady());
    } finally {
      this.running = false;
      this.scheduleRetryTimer();
      if (this.rerunRequested) {
        this.requestRun();
      }
    }
  }

  /** Favorites pull, push, pull. A failure is shown as the library's sync state. */
  private async syncFavorites(capture: FavoriteAccountScopeCapture) {
    try {
      this.runState.update(capture, FavoriteSyncRunStatus.Syncing);
      // Switching away can strand an in-flight operation because its response
      // is correctly fenced. Reset only the newly active generation's rows.
      this.repository.resetInterruptedMutations(capture);
      await this.pullLibrary(capture);
      while (
        this.captureMatchesEnvironment(capture) &&
        (await this.adapter.syncNextBatch(this.transport, capture))
      ) {
        // Keep draining bounded batches while this generation remains current.
      }
      if (!this.captureMatchesEnvironment(capture)) {
        return;
      }
      await this.pullLibrary(capture);
      this.runState.update(capture, FavoriteSyncRunStatus.Saved);
      this.favorites.retryAt = this.nextPersistedRetryAt(capture.scopeId);
    } catch (error) {
      const staleScope = isStaleScopeError(error);
      // A stale scope is the account fence working: the launch restore and
      // account switches start a new generation, and the run for it follows.
      // Don't let that account's future mutation deadline delay its initial pull.
      if (staleScope) {
        return;
      }

      logger.warn(`favorite sync paused: ${errorName(error)}`);
      const hasLocalSnapshot = !!this.runState.current(capture.scopeId)?.lastSuccessfulSyncAt;
      const failure = favoriteSyncFailure(error, hasLocalSnapshot);
      this.runState.update(
        capture,
        FavoriteSyncRunStatus.NeedsAttention,
        failure.code,
        failure.message,
        failure.retryable
      );
      if (failure.retryable) {
        this.favorites.retryAt =
          this.nextPersistedRetryAt(this.environment.account.scopeId) ??
          Date.now() + RETRY_DELAY_MS;
      }
    }
  }

  /**
   * The account's play history, after favorites. It stops at a page boundary
   * when other work is waiting, and the next loop iteration picks it up again,
   * so a long first download doesn't hold favorites. A failure is logged and
   * retried after 30 seconds; favorites never see it.
   */
  private async pullPlayHistory(capture: FavoriteAccountScopeCapture, playPull: AccountPlayPull) {
    if (!capture.userId || !this.captureMatchesEnvironment(capture)) {
      return;
    }

    if (this.historyStatus !== 'ready') this.setHistoryStatus('loading');
    try {
      const isCurrent = () =>
        this.repository.isCaptureCurrent(capture) && this.captureMatchesEnvironment(capture);
      const outcome = await playPull.pull(capture.userId, isCurrent, () => this.rerunRequested);
      if (!isCurrent()) return;
      if (outcome === 'complete') this.setHistoryStatus('ready');
      this.plays.retryAt = undefined;
      // It stopped for other work; the next loop iteration continues from the saved cursor.
      if (outcome === 'yielded') {
        this.plays.requested = true;
      }
    } catch (error) {
      if (isStaleScopeError(error)) {
        return;
      }
      if (!this.captureMatchesEnvironment(capture)) return;
      this.setHistoryStatus('failed');
      logger.warn(`play history pull paused: ${errorName(error)}`);
      // A refusal (a 4xx) won't change in 30 seconds, so it waits for the next
      // trigger (foreground, sign-in, opening history) instead of a timer.
      if (isTransientFailure(error)) {
        this.plays.retryAt = Date.now() + RETRY_DELAY_MS;
      }
    }
  }

  /** Replaces the library base with a fresh snapshot; it always sets a new cursor. */
  private async pullSnapshot(capture: FavoriteAccountScopeCapture) {
    const snapshot =
      await this.accountsApi.request<FavoriteLibrarySnapshot>('/v1/library/snapshot');
    this.adapter.applySnapshot(capture, snapshot);
  }

  private async pullLibrary(capture: FavoriteAccountScopeCapture) {
    let syncState = this.runState.current(capture.scopeId);

    if (!syncState?.libraryCursor) {
      await this.pullSnapshot(capture);
      syncState = this.runState.current(capture.scopeId);
    }

    while (syncState?.libraryCursor) {
      const requestedCursor = syncState.libraryCursor;
      let page: FavoriteLibraryChanges;
      try {
        page = await this.accountsApi.request<FavoriteLibraryChanges>(
          `/v1/library/changes?after=${encodeURIComponent(requestedCursor)}`
        );
      } catch (error) {
        if (isExpiredCursor(error)) {
          await this.pullSnapshot(capture);
          return;
        }
        throw error;
      }

      this.adapter.applyChanges(capture, page);
      syncState = this.runState.current(capture.scopeId);
      if (!syncState?.libraryCursor) {
        // The page came from a restored server; a snapshot starts over and ends this run.
        await this.pullSnapshot(capture);
        return;
      }
      if (!page.has_more) {
        return;
      }
      if (page.next_cursor === requestedCursor) {
        throw new Error('A paged favorite response did not advance its cursor.');
      }
    }
  }

  private readonly transport: FavoriteMutationTransport = {
    sendFavoriteMutations: (request) =>
      this.accountsApi.request<FavoriteMutationBatchResponse>(
        '/v1/library/favorite-mutations:batch',
        jsonPost(request)
      ),
  };

  private nextPersistedRetryAt(scopeId: string) {
    const nextAttemptAts = this.repository.realm
      .objects(FavoriteMutation)
      .filtered(
        'scopeId == $0 AND state == $1 AND nextAttemptAt != nil',
        scopeId,
        FavoriteMutationState.Pending
      )
      .map((mutation) => mutation.nextAttemptAt);

    return earliestFutureRetryAt(nextAttemptAts);
  }

  private captureMatchesEnvironment(capture: FavoriteAccountScopeCapture) {
    return (
      this.canRun(this.environment) &&
      capture.scopeId === this.environment.account.scopeId &&
      capture.generation === this.environment.account.generation
    );
  }

  private canRun(environment: LibrarySyncEnvironment) {
    return (
      environment.account.isAuthenticated &&
      environment.appIsActive &&
      environment.canMakeNetworkRequests
    );
  }

  private isDue(deadline: number | undefined) {
    return !deadline || deadline <= Date.now();
  }

  private isReady(step: SyncStep) {
    return step.requested && this.isDue(step.retryAt);
  }

  private allSteps() {
    return this.playPull ? [this.favorites, this.plays] : [this.favorites];
  }

  private anyStepReady() {
    return this.allSteps().some((step) => this.isReady(step));
  }

  /** Arms the timer for the earliest future step deadline, moving an armed timer earlier. */
  private scheduleRetryTimer() {
    const deadlines = this.allSteps()
      .map((step) => step.retryAt)
      .filter((deadline): deadline is number => deadline !== undefined && deadline > Date.now());
    if (!this.started || deadlines.length === 0) {
      return;
    }
    const at = Math.min(...deadlines);
    if (this.retryTimer && this.retryTimerAt !== undefined && this.retryTimerAt <= at) {
      return;
    }

    this.clearRetryTimer();
    this.retryTimerAt = at;
    this.retryTimer = setTimeout(
      () => {
        this.retryTimer = undefined;
        this.retryTimerAt = undefined;
        // A step whose deadline passed runs again: a failure to retry, or a mutation's backoff.
        this.requestRun(this.allSteps().filter((step) => step.retryAt && this.isDue(step.retryAt)));
      },
      Math.max(0, at - Date.now())
    );
  }

  private clearRetryTimer() {
    clearTimeout(this.retryTimer);
    this.retryTimer = undefined;
    this.retryTimerAt = undefined;
  }
}

function jsonPost(body: FavoriteMutationBatchRequest): RequestInit {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  };
}

function isExpiredCursor(error: unknown) {
  return (
    error instanceof AccountsApiError &&
    error.status === 410 &&
    error.code === 'sync_cursor_expired'
  );
}

function isStaleScopeError(error: unknown) {
  return error instanceof StaleAccountScopeError || error instanceof StaleFavoriteAccountScopeError;
}

/** The error's class and, for account API errors, its code (no message, which may name the account). */
function errorName(error: unknown) {
  if (error instanceof AccountsApiError && error.code) {
    return `${error.name} (${error.code})`;
  }
  return error instanceof Error ? error.name : 'unknown_error';
}

/** Network failures, timeouts, rate limits and server errors; anything else is a refusal. */
function isTransientFailure(error: unknown) {
  if (error instanceof AccountsApiError) {
    return error.retryable;
  }
  if (error instanceof CatalogHttpError) {
    return error.status === 408 || error.status === 429 || error.status >= 500;
  }
  return true;
}
