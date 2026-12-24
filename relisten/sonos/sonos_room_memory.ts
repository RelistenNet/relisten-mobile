import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Where this device remembers the room it chose, per account, across
 * launches: the playback handle of the room's queue. Only this device's own
 * choice is remembered, so a relaunch never takes over another device's room.
 */
export interface SonosRoomMemory {
  // Keep the last confirmed room until the new choice is known to have landed.
  loadPending(account: string): Promise<string | undefined>;
  savePending(account: string, requestId: string | undefined): Promise<void>;
  load(account: string): Promise<string | undefined>;
  save(account: string, handle: string | undefined): Promise<void>;
}

const roomKey = (account: string) => `relisten.sonos.room.${account}`;
const pendingKey = (account: string) => `relisten.sonos.pending.${account}`;

const read = async (key: string) => (await AsyncStorage.getItem(key)) ?? undefined;
const write = (key: string, value: string | undefined) =>
  value === undefined ? AsyncStorage.removeItem(key) : AsyncStorage.setItem(key, value);

export const asyncStorageRoomMemory: SonosRoomMemory = {
  loadPending: (account) => read(pendingKey(account)),
  savePending: (account, requestId) => write(pendingKey(account), requestId),
  load: (account) => read(roomKey(account)),
  save: (account, handle) => write(roomKey(account), handle),
};

/** Forgets a deleted account's room. */
export function forgetSonosRoom(account: string): Promise<void> {
  return AsyncStorage.multiRemove([roomKey(account), pendingKey(account)]);
}
