import { toClipTime, playedSeconds } from '@/relisten/playlists/playlist_ranges';
import { describe, expect, it, vi } from 'vitest';

vi.mock('react-native-google-cast', () => ({
  default: {},
  MediaPlayerState: {},
  MediaQueueType: { PLAYLIST: 'PLAYLIST' },
  MediaRepeatMode: { OFF: 'OFF', SINGLE: 'SINGLE', ALL: 'ALL' },
}));
vi.mock('@/modules/relisten-audio-player', () => ({ RelistenPlaybackState: {} }));
vi.mock('@/relisten/player/relisten_player_queue', () => ({
  PlayerRepeatState: { REPEAT_OFF: 1, REPEAT_TRACK: 2, REPEAT_QUEUE: 3 },
  PlayerShuffleState: { SHUFFLE_OFF: 1, SHUFFLE_ON: 2 },
}));
vi.mock('@/relisten/util/logging', () => ({ log: { extend: () => ({ debug: vi.fn() }) } }));

import type { RemoteMediaClient } from 'react-native-google-cast';
import { buildQueueData, castClipOf, CastPlaybackDriver } from './cast_driver';
import type { PlayerQueueTrack } from '@/relisten/player/relisten_player_queue';
import type { PlaybackQueueContext } from '@/relisten/player/playback_driver';

function track(identifier: string, startMs?: number, endMs?: number) {
  return {
    identifier,
    sourceTrack: { uuid: identifier },
    fileTime: (elapsed: number) => (startMs ?? 0) / 1000 + elapsed,
    toStreamable: () => ({
      identifier,
      url: `https://example.com/${identifier}.mp3`,
      title: identifier,
      artist: '',
      albumTitle: '',
      albumArt: '',
      startMs,
      endMs,
    }),
  } as unknown as PlayerQueueTrack;
}

describe('cast clips', () => {
  it('starts and ends each trimmed item at its clip', () => {
    const data = buildQueueData({
      orderedTracks: [track('clip', 60_000, 180_000), track('whole')],
      startIndex: 0,
      startTimeMs: 30_000,
      repeatState: 1,
    } as unknown as PlaybackQueueContext);

    expect(data.items?.[0]).toMatchObject({
      startTime: 60,
      playbackDuration: 120,
      mediaInfo: { customData: { startMs: 60_000, endMs: 180_000 } },
    });
    expect(data.items?.[1].startTime).toBeUndefined();
    expect(data.items?.[1].playbackDuration).toBeUndefined();
    // The player's 30 s into the clip is 1:30 into the file.
    expect(data.startTime).toBe(90);
  });

  it('reads receiver times back into the clip', () => {
    const clip = castClipOf({
      identifier: 'clip',
      startMs: 60_000,
      endMs: 180_000,
    });
    expect(toClipTime(clip, 90)).toBe(30);
    expect(playedSeconds(clip, 600)).toBe(120);
    expect(playedSeconds(castClipOf({ startMs: 60_000 }), 600)).toBe(540);
    expect(playedSeconds(castClipOf(undefined), 600)).toBe(600);
  });
});

it('keeps listening when Cast disconnects during initial reads and status refresh', async () => {
  const disconnected = async () => {
    throw new Error('No session');
  };
  let reportProgress!: (seconds: number) => void;
  const driver = new CastPlaybackDriver({
    requestStatus: disconnected,
    getMediaStatus: disconnected,
    getStreamPosition: disconnected,
    onMediaStatusUpdated: () => ({ remove: vi.fn() }),
    onMediaProgressUpdated(listener: (seconds: number) => void) {
      reportProgress = listener;
      return { remove: vi.fn() };
    },
  } as unknown as RemoteMediaClient);
  const position = vi.fn();
  const unsubscribe = driver.subscribe(vi.fn(), position);
  await driver.requestStatus();
  reportProgress(42);
  expect(position).toHaveBeenCalledWith(42);
  unsubscribe();
});
