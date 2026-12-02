import Realm from 'realm';

/** Schema 30 gave signed-out history an intended owner and an import state. */
const PLAY_HISTORY_OWNER_SCHEMA_VERSION = 30;

interface HistoryRow {
  destinationUserId?: string;
  intendedOwnerUserId?: string;
  importBlocked: boolean;
  fromAccount: boolean;
}

/**
 * Before schema 30, a play recorded while signed out had no owner. Those rows
 * go to the account last signed in on this device, the one a playlist created
 * in the same state belongs to. On a device that never signed in they stay
 * unowned, and the first account to sign in gets them. Realm doesn't fill a
 * new property's default into existing rows, so both flags are written too.
 */
export function migratePlayHistoryOwners(oldRealm: Realm, newRealm: Realm) {
  if (oldRealm.schemaVersion >= PLAY_HISTORY_OWNER_SCHEMA_VERSION) {
    return;
  }

  const lastSignedInUserId =
    newRealm.objectForPrimaryKey<{ lastSignedInUserId?: string }>('PlaylistDeviceState', 'device')
      ?.lastSignedInUserId ?? undefined;

  for (const row of newRealm.objects<HistoryRow>('PlaybackHistoryEntry')) {
    row.importBlocked = false;
    row.fromAccount = false;
    if (!row.destinationUserId && lastSignedInUserId) {
      row.intendedOwnerUserId = lastSignedInUserId;
    }
  }
}
