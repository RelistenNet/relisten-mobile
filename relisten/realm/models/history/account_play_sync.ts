import Realm from 'realm';

/**
 * Where this device is in an account's play history feed
 * (`GET /v1/history/plays`), one row per account that has signed in here.
 */
export class AccountPlaySyncState extends Realm.Object<AccountPlaySyncState> {
  static schema: Realm.ObjectSchema = {
    name: 'AccountPlaySyncState',
    primaryKey: 'userId',
    properties: {
      userId: 'string',
      // Opaque; absent until the first page, and after a reset replays the feed.
      cursor: 'string?',
      // The last time a pull reached the end of the feed.
      completedAt: 'date?',
      // Clear History: plays qualified at or before this never come back here.
      clearedBefore: 'date?',
    },
  };

  userId!: string;
  cursor?: string;
  completedAt?: Date;
  clearedBefore?: Date;
}

/**
 * A downloaded play whose track the catalog couldn't supply yet. It becomes a
 * history row once the track resolves. `nextAttemptAt` follows the outcome:
 * soon after a failed request, 30 days after `unavailable`.
 */
export class PendingAccountPlay extends Realm.Object<PendingAccountPlay> {
  static schema: Realm.ObjectSchema = {
    name: 'PendingAccountPlay',
    primaryKey: 'key',
    properties: {
      // `${userId} ${playId} ${qualifiedAt}`: the account's own key for the play.
      key: 'string',
      userId: { type: 'string', indexed: true },
      playId: 'string',
      trackId: 'string',
      qualifiedAt: 'date',
      startedAt: 'date',
      appType: 'int',
      offline: 'bool',
      playlistId: 'string?',
      playlistEntryId: 'string?',
      catalogDurationMs: 'int?',
      nextAttemptAt: 'date',
    },
  };

  key!: string;
  userId!: string;
  playId!: string;
  trackId!: string;
  qualifiedAt!: Date;
  startedAt!: Date;
  appType!: number;
  offline!: boolean;
  playlistId?: string;
  playlistEntryId?: string;
  catalogDurationMs?: number;
  nextAttemptAt!: Date;
}

export const ACCOUNT_PLAY_REALM_MODELS = [AccountPlaySyncState, PendingAccountPlay];
