import { describe, expect, it, vi } from 'vitest';

vi.mock('@react-native-community/netinfo', () => ({ useNetInfo: vi.fn() }));
vi.mock('@/relisten/realm/models/user_settings_repo', () => ({ useUserSettings: vi.fn() }));
vi.mock('@/relisten/util/logging', () => ({ log: { extend: () => ({}) } }));

import { OfflineModeSetting } from '@/relisten/realm/models/user_settings';
import { queuesDownloadedTracksOnly } from './netinfo';

const { Automatic, AlwaysOffline } = OfflineModeSetting;

describe('queuing only downloaded tracks', () => {
  it.each([
    ['Wi-Fi with internet', { type: 'wifi', isInternetReachable: true }, Automatic, false],
    [
      'cold start before the first reachability check',
      { type: 'wifi', isInternetReachable: null },
      Automatic,
      false,
    ],
    [
      'captive Wi-Fi without internet',
      { type: 'wifi', isInternetReachable: false },
      Automatic,
      true,
    ],
    ['airplane mode', { type: 'none', isInternetReachable: false }, Automatic, true],
    ['Always Offline on Wi-Fi', { type: 'wifi', isInternetReachable: true }, AlwaysOffline, true],
  ] as const)('%s', (_case, network, offlineMode, expected) => {
    expect(queuesDownloadedTracksOnly(network, offlineMode)).toBe(expected);
  });
});
