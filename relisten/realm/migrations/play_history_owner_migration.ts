import Realm from 'realm';

/** Schema 30 gave signed-out history an intended owner and an import state. */
const PLAY_HISTORY_OWNER_SCHEMA_VERSION = 30;

interface HistoryRow {
  intendedOwnerUserId?: string;
}

/**
 * Before schema 30, a play recorded while signed out had no owner. Those rows
 * go to the account last signed in on this device, the one a playlist created
 * in the same state belongs to. On a device that never signed in they stay
 * unowned, and the first account to sign in gets them. The new flags read as
 * false on existing rows, as Realm stores a new non-optional bool.
 */
export function migratePlayHistoryOwners(oldRealm: Realm, newRealm: Realm) {
  if (oldRealm.schemaVersion >= PLAY_HISTORY_OWNER_SCHEMA_VERSION) {
    return;
  }

  const lastSignedInUserId = newRealm.objectForPrimaryKey<{ lastSignedInUserId?: string }>(
    'PlaylistDeviceState',
    'device'
  )?.lastSignedInUserId;
  if (!lastSignedInUserId) {
    return;
  }

  for (const row of newRealm
    .objects<HistoryRow>('PlaybackHistoryEntry')
    .filtered('destinationUserId == null')) {
    row.intendedOwnerUserId = lastSignedInUserId;
  }
}
