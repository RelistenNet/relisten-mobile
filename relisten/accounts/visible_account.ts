import Realm from 'realm';
import {
  PLAYLIST_DEVICE_STATE_ID,
  PlaylistDeviceState,
} from '@/relisten/realm/models/playlists/playlist';
import { useObject } from '@/relisten/realm/schema';
import { useAccountScope } from '@/relisten/accounts/account_context';

/**
 * The account whose data the device shows: the signed-in account, or, while
 * signed out, the last one signed in here. Another account's playlists and
 * history stay on the device, hidden until it signs in again. Playlists
 * introduced the value, so it lives on `PlaylistDeviceState`; this module is
 * the one place outside playlists that reads it.
 */
/** Outside React: the last account signed in here, which is the signed-in one once playlist sync records it. */
export function lastSignedInUserId(realm: Realm): string | null {
  return (
    realm.objectForPrimaryKey(PlaylistDeviceState, PLAYLIST_DEVICE_STATE_ID)?.lastSignedInUserId ??
    null
  );
}

/**
 * The visible account for screens. The signed-in account wins as soon as it is
 * signed in, before playlist sync records it as the last one. Re-renders only
 * when the account changes, not on every playlist edit.
 */
export function useVisibleAccountUserId(): string | null {
  const scope = useAccountScope();
  const lastSignedIn =
    useObject(PlaylistDeviceState, PLAYLIST_DEVICE_STATE_ID, ['lastSignedInUserId'])
      ?.lastSignedInUserId ?? null;
  return scope.isAuthenticated ? scope.userId : lastSignedIn;
}
