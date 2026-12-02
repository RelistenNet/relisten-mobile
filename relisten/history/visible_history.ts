import Realm from 'realm';
import { PlaybackHistoryEntry } from '@/relisten/realm/models/history/playback_history_entry';

/**
 * Which history rows the listener sees, given the visible owner (the
 * signed-in account, or the last one signed in here): that owner's plays,
 * downloaded or recorded here, plus signed-out plays that belong to it or to
 * no one. Another account's plays stay on the device, hidden until it signs in
 * again, as its playlists are. With no visible owner, only unowned plays show.
 *
 * Every history reader filters with this before sorting or slicing.
 */
export function filterVisibleHistory(
  rows: Realm.Results<PlaybackHistoryEntry>,
  owner: string | null
): Realm.Results<PlaybackHistoryEntry> {
  if (!owner) {
    return rows.filtered('destinationUserId == null AND intendedOwnerUserId == null');
  }
  return rows.filtered(
    'destinationUserId == $0 OR ' +
      '(destinationUserId == null AND (intendedOwnerUserId == null OR intendedOwnerUserId == $0))',
    owner
  );
}

export function visibleHistory(realm: Realm, owner: string | null) {
  return filterVisibleHistory(realm.objects(PlaybackHistoryEntry), owner);
}

/** Whether one row is visible, for screens and CarPlay actions that open a row by ID. */
export function isHistoryEntryVisible(entry: PlaybackHistoryEntry, owner: string | null) {
  if (entry.destinationUserId) {
    return entry.destinationUserId === owner;
  }
  return !entry.intendedOwnerUserId || entry.intendedOwnerUserId === owner;
}
