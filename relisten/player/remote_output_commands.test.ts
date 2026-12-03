import { describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const listeners = new Map<string, ((event: unknown) => void)[]>();
  return {
    listeners,
    nativeModule: { setRemoteOutput: vi.fn() },
    emit: (name: string, event: unknown) =>
      listeners.get(name)?.forEach((listener) => listener(event)),
  };
});

vi.mock('expo-modules-core', () => ({
  EventEmitter: class {
    addListener(name: string, listener: (event: unknown) => void) {
      mocks.listeners.set(name, [...(mocks.listeners.get(name) ?? []), listener]);
      return { remove: vi.fn() };
    }
  },
  requireNativeModule: () => mocks.nativeModule,
}));
vi.mock('@/relisten/util/logging', () => ({
  log: { extend: () => ({ debug: vi.fn(), warn: vi.fn() }) },
}));

import { nativePlayer, type RelistenRemoteOutputState } from '@/modules/relisten-audio-player';

const room = (generation: number): RelistenRemoteOutputState => ({
  generation,
  playing: true,
  title: 'Loser',
  artist: 'Grateful Dead',
  albumTitle: 'Playing on Office',
  observedAtMs: 0,
});

describe('lock-screen commands for a remote output', () => {
  it('reach JavaScript only for the remote output shown now', () => {
    const received: unknown[] = [];
    nativePlayer.addRemoteControlListener((event) => received.push(event));

    nativePlayer.setRemoteOutput(room(2));
    mocks.emit('onRemoteControl', { method: 'pause', generation: 1 });
    mocks.emit('onRemoteControl', { method: 'pause', generation: 2 });
    nativePlayer.setRemoteOutput(null);
    mocks.emit('onRemoteControl', { method: 'play', generation: 2 });
    // Commands for the phone's own stream carry no generation.
    mocks.emit('onRemoteControl', { method: 'nextTrack' });

    expect(received).toEqual([{ method: 'pause', generation: 2 }, { method: 'nextTrack' }]);
  });
});
