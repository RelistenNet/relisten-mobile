import { describe, expect, it, vi } from 'vitest';
import type { PlayerStateProps } from '@/relisten/realm/models/player_state';

const mocks = vi.hoisted(() => ({
  save: vi.fn<(realm: unknown, state: PlayerStateProps) => void>(),
}));
vi.mock('@/modules/relisten-audio-player', () => ({ nativePlayer: { setNextStream: vi.fn() } }));
vi.mock('@/relisten/player/native_playback_state_hooks', () => ({ addPlayerListeners: vi.fn() }));
vi.mock('@/relisten/realm/schema', () => ({ realm: {} }));
vi.mock('@/relisten/realm/models/player_state', () => ({ PlayerState: { upsert: mocks.save } }));
vi.mock('@/relisten/realm/models/source_track', () => ({ SourceTrack: class {} }));
vi.mock('@/relisten/util/logging', () => ({
  log: { debug: vi.fn(), extend: () => ({ debug: vi.fn(), warn: vi.fn() }) },
}));

import { RelistenPlayerQueue, PlayerQueueTrack } from './relisten_player_queue';
import type { RelistenPlayer } from './relisten_player';
import type { SourceTrack } from '@/relisten/realm/models/source_track';

describe('trimmed playlist occurrences', () => {
  const sourceTrack = {
    uuid: 'scarlet',
    duration: 600,
    streamingUrl: () => 'https://example.com/scarlet.mp3',
    downloadedFileLocation: () => 'unused',
    offlineInfo: undefined,
    supportsOfflineDownload: () => false,
  } as unknown as SourceTrack;

  function trimmed(startMs?: number, endMs?: number) {
    const track = new PlayerQueueTrack(sourceTrack, 'Scarlet Begonias', '', '', '', '');
    track.playlistContext = {
      playlistId: 'p',
      entryId: 'e',
      segmentInstanceId: 's',
      startMs,
      endMs,
    };
    return track;
  }

  it('plays the trimmed part, in seconds from its start', () => {
    const clip = trimmed(60_000, 180_000);
    expect(clip.clipStartSeconds).toBe(60);
    expect(clip.playbackDuration).toBe(120);
    // A guide timestamp in the file's time lands inside the clip, clamped to it.
    expect(clip.clipTime(90)).toBe(30);
    expect(clip.clipTime(10)).toBe(0);
    expect(clip.clipTime(500)).toBe(120);

    expect(trimmed(60_000).playbackDuration).toBe(540);
    // An end past the file (the server doesn't know durations) stops at it.
    expect(trimmed(undefined, 900_000).playbackDuration).toBe(600);
    expect(new PlayerQueueTrack(sourceTrack, '', '', '', '', '').playbackDuration).toBe(600);
  });

  it('hands native the range and keeps it in copies', () => {
    const clip = trimmed(60_000, 180_000);
    expect(clip.toStreamable(false)).toMatchObject({ startMs: 60_000, endMs: 180_000 });
    expect(clip.newOccurrence().playlistContext).toMatchObject({ startMs: 60_000, endMs: 180_000 });
    expect(trimmed().toStreamable(false).startMs).toBeUndefined();
  });

  it('saves the range with the queue', () => {
    mocks.save.mockClear();
    const player = {
      checkpointProgress: () => undefined,
      setNextStream: vi.fn(),
      cancelPendingPlayRequests: vi.fn(),
    };
    const queue = new RelistenPlayerQueue(player as unknown as RelistenPlayer);
    queue.replaceQueue([trimmed(60_000), trimmed()], undefined);
    queue.flushPlayerState();

    expect(mocks.save.mock.lastCall![1].queueEntries).toMatchObject([
      { startMs: 60_000, endMs: null },
      { startMs: null, endMs: null },
    ]);
  });
});
