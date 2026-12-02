import Realm from 'realm';
import {
  PLAYLIST_DEVICE_STATE_ID,
  PlaylistDeviceState,
} from '@/relisten/realm/models/playlists/playlist';
import { useObject } from '@/relisten/realm/schema';

/**
 * The account whose data the device shows: the signed-in account, or, while
 * signed out, the last one signed in here. Another account's playlists and
 * history stay on the device, hidden until it signs in again. Playlists
 * introduced the value, so it lives on `PlaylistDeviceState`; this module is
 * the one place outside playlists that reads it.
 */
export function lastSignedInUserId(realm: Realm): string | null {
  return (
    realm.objectForPrimaryKey(PlaylistDeviceState, PLAYLIST_DEVICE_STATE_ID)?.lastSignedInUserId ??
    null
  );
}

/** Re-renders only when the visible account changes, not on every playlist edit. */
export function useLastSignedInUserId(): string | null {
  return (
    useObject(PlaylistDeviceState, PLAYLIST_DEVICE_STATE_ID, ['lastSignedInUserId'])
      ?.lastSignedInUserId ?? null
  );
}
