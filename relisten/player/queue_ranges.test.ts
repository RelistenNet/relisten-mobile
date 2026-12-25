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

import { RelistenPlayerQueue, PlayerQueueTrack, transitionMs } from './relisten_player_queue';
import type { RelistenPlayer } from './relisten_player';
import type { SourceTrack } from '@/relisten/realm/models/source_track';

it('sends native playback a clean title while keeping the recorded title for the setlist', () => {
  const sourceTrack = {
    title: 'Melanie* >',
    footnotes: [{ marker: '*', text: 'with Matt Peskie on meows', start: 7, length: 1 }],
    artist: { name: 'Guster' },
    source: { displayDate: '2003-12-20' },
    show: { uuid: 'show' },
    streamingUrl: () => 'https://example.com/melanie.mp3',
  } as unknown as SourceTrack;
  const entry = PlayerQueueTrack.fromSourceTrack(sourceTrack);
  expect(entry.toStreamable(false).title).toBe('Melanie >');
  expect(entry.sourceTrack.title).toBe('Melanie* >');
});

describe('trimmed playlist occurrences', () => {
  const sourceTrack = {
    uuid: 'scarlet',
    duration: 600,
    streamingUrl: () => 'https://example.com/scarlet.mp3',
    downloadedFileLocation: () => 'unused',
    offlineInfo: undefined,
    supportsOfflineDownload: () => false,
  } as unknown as SourceTrack;

  function trimmed(startMs?: number, endMs?: number, source = sourceTrack) {
    const track = new PlayerQueueTrack(source, 'Scarlet Begonias', '', '', '', '');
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
    expect(clip.fileTime(0)).toBe(60);
    expect(clip.playbackDuration).toBe(120);
    // A guide timestamp in the file's time lands inside the clip, clamped to it.
    expect(clip.playbackTime(90)).toBe(30);
    expect(clip.fileTime(30)).toBe(90);
    expect(clip.playbackTime(10)).toBe(0);
    expect(clip.playbackTime(500)).toBe(120);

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

  it('fades skips and different recordings but keeps exact chapter boundaries and segues continuous', () => {
    const first = trimmed(10_000, 90_000, {
      ...sourceTrack,
      sourceUuid: 'tape',
      trackPosition: 1,
    } as SourceTrack);
    const next = trimmed(90_000);
    first.playlistContext!.crossfadeMs = next.playlistContext!.crossfadeMs = 8000;
    expect(transitionMs(first, next)).toBe(0);
    next.playlistContext!.startMs = 100_000;
    expect(transitionMs(first, next)).toBe(8000);
    next.playlistContext!.crossfadeMs = 0;
    expect(transitionMs(first, next)).toBe(0);
    const segue = trimmed(undefined, undefined, {
      ...sourceTrack,
      uuid: 'fire',
      sourceUuid: 'tape',
      trackPosition: 2,
    } as SourceTrack);
    segue.playlistContext!.crossfadeMs = 4000;
    first.playlistContext!.endMs = undefined;

    expect(transitionMs(first, segue)).toBe(0);
    // A room snapshot spells out both natural file boundaries.
    first.playlistContext!.endMs = 600_000;
    segue.playlistContext!.startMs = 0;
    expect(transitionMs(first, segue)).toBe(0);
    segue.sourceTrack.sourceUuid = 'another tape';
    expect(transitionMs(first, segue)).toBe(4000);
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
