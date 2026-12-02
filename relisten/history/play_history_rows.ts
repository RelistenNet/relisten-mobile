import Realm from 'realm';
import { PlaybackHistoryEntry } from '@/relisten/realm/models/history/playback_history_entry';
import {
  AccountPlaySyncState,
  PendingAccountPlay,
} from '@/relisten/realm/models/history/account_play_sync';
import { visibleHistory } from '@/relisten/history/visible_history';

/**
 * Signed-out plays claimed for an account and not yet imported into it. Uploads
 * and the history setting share this definition. Pass `userId` for one account.
 */
export function waitingImports(realm: Realm, userId?: string) {
  const waiting = realm
    .objects(PlaybackHistoryEntry)
    .filtered(
      "importedAt == null AND uploadOrigin == 'anonymous_import' AND importBlocked == false"
    );
  return userId ? waiting.filtered('destinationUserId == $0', userId) : waiting;
}

/**
 * Turning history off means nothing recorded before the change is sent later.
 * Plays not yet reported are discarded. Signed-out plays that haven't been
 * imported into their account yet stay in the device's history, but are never
 * sent to it.
 */
export function discardUnreportedPlays(realm: Realm) {
  const unreported = realm.objects(PlaybackHistoryEntry).filtered('publishedAt == null');
  const notImported = [
    ...waitingImports(realm),
    ...realm
      .objects(PlaybackHistoryEntry)
      .filtered(
        'destinationUserId == null AND publishedAt != null AND importBlocked == false ' +
          'AND fromAccount == false'
      ),
  ];
  if (unreported.length === 0 && notImported.length === 0) {
    return;
  }

  realm.write(() => {
    realm.delete(unreported);
    for (const entry of notImported) {
      entry.importBlocked = true;
    }
  });
}

/**
 * Signed-out plays recorded when no account had signed in on this device
 * belong to the first account that does. Runs in a write owned by the caller.
 */
export function adoptUnownedPlays(realm: Realm, userId: string) {
  const unowned = realm
    .objects(PlaybackHistoryEntry)
    .filtered(
      'destinationUserId == null AND intendedOwnerUserId == null AND importBlocked == false ' +
        'AND fromAccount == false'
    );
  for (const entry of [...unowned]) {
    entry.intendedOwnerUserId = userId;
  }
}

/**
 * The account was deleted. Runs in a write owned by the caller.
 *
 * - Plays downloaded from it, plays not yet uploaded to it, and its sync state go.
 * - Plays recorded on this device that it had, or would have imported, stay as
 *   device history with no owner, and never upload to another account.
 */
export function forgetAccountPlays(realm: Realm, userId: string) {
  realm.delete(
    realm
      .objects(PlaybackHistoryEntry)
      .filtered('destinationUserId == $0 AND (fromAccount == true OR publishedAt == null)', userId)
  );
  realm.delete(realm.objects(PendingAccountPlay).filtered('userId == $0', userId));
  const syncState = realm.objectForPrimaryKey(AccountPlaySyncState, userId);
  if (syncState) {
    realm.delete(syncState);
  }

  const kept = realm
    .objects(PlaybackHistoryEntry)
    .filtered('destinationUserId == $0 OR intendedOwnerUserId == $0', userId);
  for (const entry of [...kept]) {
    entry.destinationUserId = undefined;
    entry.intendedOwnerUserId = undefined;
    entry.playId = undefined;
    entry.uploadOrigin = undefined;
    entry.importedAt = undefined;
    entry.importBlocked = true;
  }
}

/**
 * Startup repair is deleting these rows. Rows owned by an account are on the
 * account too, so its feed restarts and the next pull brings back the ones it
 * can. Dedup by play ID keeps the replay from duplicating the rest. Runs in a
 * write owned by the caller.
 */
export function replayAccountPlayFeeds(realm: Realm, deleted: Iterable<PlaybackHistoryEntry>) {
  const userIds = new Set<string>();
  for (const entry of deleted) {
    if (entry.destinationUserId) {
      userIds.add(entry.destinationUserId);
    }
  }
  for (const userId of userIds) {
    const state = realm.objectForPrimaryKey(AccountPlaySyncState, userId);
    if (state) {
      state.cursor = undefined;
      state.completedAt = undefined;
    }
  }
}

/**
 * Clear History: deletes the plays `owner` sees on this device and keeps them
 * from coming back here. The account keeps them, so another device still has
 * them. Plays qualified at or before now are never downloaded here again.
 */
export function clearVisibleHistory(realm: Realm, owner: string | null, now = new Date()) {
  realm.write(() => {
    realm.delete(visibleHistory(realm, owner));
    if (!owner) {
      return;
    }
    realm.delete(realm.objects(PendingAccountPlay).filtered('userId == $0', owner));
    const state =
      realm.objectForPrimaryKey(AccountPlaySyncState, owner) ??
      realm.create(AccountPlaySyncState, { userId: owner });
    state.clearedBefore = now;
  });
}
