import { describe, expect, it, vi } from 'vitest';

vi.mock('@/modules/relisten-audio-player', () => ({ nativePlayer: {} }));
vi.mock('expo-crypto', () => ({ getRandomValues: (bytes: Uint8Array) => bytes }));
vi.mock('@/relisten/events', () => ({ sharedStatsigClient: vi.fn() }));
vi.mock('@/relisten/util/logging', () => ({
  log: { extend: () => ({ debug: vi.fn() }) },
}));

import { isSonosBackgroundSessionOn } from './sonos_remote_output';

const gate = (value: boolean, reason: string) => ({ value, details: { reason } });

describe('isSonosBackgroundSessionOn', () => {
  it('is on before Statsig has values, or when it doesn’t know the gate', () => {
    expect(isSonosBackgroundSessionOn(gate(false, 'Uninitialized'))).toBe(true);
    expect(isSonosBackgroundSessionOn(gate(false, 'NoValues'))).toBe(true);
    expect(isSonosBackgroundSessionOn(gate(false, 'Network:Unrecognized'))).toBe(true);
  });

  it('turns off only when Statsig knows the gate and it fails', () => {
    expect(isSonosBackgroundSessionOn(gate(false, 'Network:Recognized'))).toBe(false);
    expect(isSonosBackgroundSessionOn(gate(false, 'Cache:Recognized'))).toBe(false);
    expect(isSonosBackgroundSessionOn(gate(true, 'Network:Recognized'))).toBe(true);
  });
});
