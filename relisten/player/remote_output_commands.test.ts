import { describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const listeners = new Map<string, ((event: unknown) => void)[]>();
  return {
    nativeModule: {
      setRemoteOutput: vi.fn(),
      addListener(name: string, listener: (event: unknown) => void) {
        if (name === 'onTrackStreamingCacheComplete') {
          throw new Error('Android does not declare the iOS streaming cache event');
        }
        listeners.set(name, [...(listeners.get(name) ?? []), listener]);
        return { remove: () => listeners.delete(name) };
      },
    },
    emit: (name: string, event: unknown) =>
      listeners.get(name)?.forEach((listener) => listener(event)),
  };
});

vi.mock('react-native', () => ({ Platform: { OS: 'android' } }));
vi.mock('expo-modules-core', () => ({
  requireNativeModule: () => mocks.nativeModule,
}));
vi.mock('@/relisten/util/logging', () => ({
  log: { extend: () => ({ debug: vi.fn(), warn: vi.fn() }) },
}));

import { nativePlayer, type RelistenRemoteOutputState } from '@/modules/relisten-audio-player';
import { addPlayerListeners } from '@/relisten/player/native_playback_state_hooks';
import { remoteControlEvent } from '@/relisten/player/shared_state';

it('connects Android media keys to shared playback state on first launch', () => {
  const dispose = addPlayerListeners();
  mocks.emit('onRemoteControl', { method: 'nextTrack' });
  expect(remoteControlEvent.lastState()).toEqual({ method: 'nextTrack' });
  dispose?.();
});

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
