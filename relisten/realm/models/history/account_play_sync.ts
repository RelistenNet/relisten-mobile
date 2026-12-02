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

export const ACCOUNT_PLAY_REALM_MODELS = [AccountPlaySyncState];
