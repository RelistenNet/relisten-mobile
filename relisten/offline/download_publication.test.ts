import { beforeEach, expect, it, vi } from 'vitest';

import { SourceTrack } from '@/relisten/realm/models/source_track';

const fs = vi.hoisted(() => new Map<string, string>());
const platform = vi.hoisted(() => ({ OS: 'ios' }));
const fetchDownload = vi.hoisted(() => vi.fn());
const validate = vi.hoisted(() => vi.fn());
const write = vi.hoisted(() => vi.fn(<T>(change: () => T) => change()));

vi.mock('expo-file-system', () => ({
  Directory: class {
    constructor(readonly uri: string) {}
    create() {}
  },
  File: class {
    constructor(readonly uri: string) {}
    get exists() {
      return fs.has(this.uri);
    }
    delete() {
      fs.delete(this.uri);
    }
    moveSync(destination: { uri: string }) {
      fs.set(destination.uri, fs.get(this.uri)!);
      this.delete();
    }
    async copy(destination: { uri: string }) {
      fs.set(destination.uri, fs.get(this.uri)!);
    }
  },
  Paths: {
    document: 'file://',
    join: (base: string | { uri: string }, name: string) =>
      `${typeof base === 'string' ? base : base.uri}/${name}`,
  },
}));
vi.mock('react-native', () => ({ Platform: platform }));
vi.mock('react-native-blob-util', () => ({
  default: { config: () => ({ fetch: fetchDownload }) },
}));
vi.mock('@/relisten/realm/schema', () => ({
  realm: { write, delete: vi.fn(), objects: () => ({ filtered: () => ({ sorted: () => [] }) }) },
}));
vi.mock('@/relisten/realm/models/source_track_offline_info', () => ({
  SourceTrackOfflineInfo: class {
    status?: number;
    constructor(_realm: unknown, fields: object) {
      Object.assign(this, fields);
    }
    isValid() {
      return true;
    }
    isPlayableOffline() {
      return this.status === 2;
    }
  },
  SourceTrackOfflineInfoStatus: { Queued: 0, Downloading: 1, Succeeded: 2, Failed: 3 },
  SourceTrackOfflineInfoType: { StreamingCache: 0, UserInitiated: 1 },
}));
vi.mock('@/relisten/offline/download_validation', () => ({
  validateOfflineFile: validate,
  validateCompletedDownloadResponse: validate,
  checkExpectedDownloadMd5: async () => 'missing',
  stringifyDownloadError: String,
}));
vi.mock('@/relisten/events', () => ({
  sharedStatsigClient: () => ({ logEvent() {} }),
  trackDownloadCompletedEvent() {},
  trackDownloadFailureEvent() {},
  trackDownloadIntegrityEvent() {},
  downloadsResumedEvent() {},
}));
vi.mock('@/relisten/util/logging', () => {
  const log = { debug() {}, info() {}, warn() {}, error() {}, extend: () => log };
  return { log };
});

import { DownloadManager } from './download_manager';

const destination = 'file:///offline/track.mp3';
const streamCandidate = 'file:///cache/song.mp3';

function newTrack(url = 'https://audio.example/track.mp3') {
  return {
    uuid: 'track',
    mp3Url: url,
    streamingUrl: () => url,
    downloadedFileLocation(this: SourceTrack, codec?: 'mp3' | 'aac') {
      return (codec ?? this.offlineInfo?.codec) === 'aac'
        ? 'file:///offline/track.m4a'
        : destination;
    },
    streamingAudio: SourceTrack.prototype.streamingAudio,
    supportsOfflineDownload: SourceTrack.prototype.supportsOfflineDownload,
    isValid: () => true,
  } as unknown as SourceTrack;
}

beforeEach(() => {
  fs.clear();
  fs.set(streamCandidate, 'streamed bytes');
  fetchDownload.mockReset();
  validate.mockReset().mockResolvedValue({ downloadedBytes: 5000 });
});

it('keeps published stream bytes when a canceled explicit transfer completes late', async () => {
  const manager = new DownloadManager();
  const track = newTrack();
  const response = Promise.withResolvers<{ path: () => string; flush: () => Promise<void> }>();
  fetchDownload.mockReturnValue(
    Object.assign(response.promise, {
      progress: () => response.promise,
      // A native completion can already be queued when cancel is acknowledged.
      cancel() {},
    })
  );
  const flushed = Promise.withResolvers<void>();

  await manager.downloadTrack(track);
  expect(fetchDownload).toHaveBeenCalledOnce();
  await manager.removeDownload(track);
  await manager.publishStreamingCache(
    track,
    streamCandidate,
    5000,
    manager.offlineCacheGeneration(track.uuid)
  );
  fs.set('file:///tmp/download.mp3', 'late explicit bytes');
  response.resolve({
    path: () => '/tmp/download.mp3',
    flush: async () => {
      fs.delete('file:///tmp/download.mp3');
      flushed.resolve();
    },
  });
  await flushed.promise;

  expect(fs.get(destination)).toBe('streamed bytes');
  expect(track.offlineInfo?.isPlayableOffline()).toBe(true);
});

it.each(['before validation finishes', 'after publication'])(
  'removes the file and record when removal occurs %s',
  async (order) => {
    const manager = new DownloadManager();
    const track = newTrack();
    const validation = Promise.withResolvers<{ downloadedBytes: number }>();
    validate.mockReturnValueOnce(validation.promise);
    const publication = manager.publishStreamingCache(track, streamCandidate, 5000, 0);

    if (order === 'before validation finishes') {
      await vi.waitFor(() => expect(validate).toHaveBeenCalled());
      await manager.removeDownload(track);
    }
    validation.resolve({ downloadedBytes: 5000 });
    await publication;
    if (order === 'after publication') {
      expect(fs.get(destination)).toBe('streamed bytes');
      await manager.removeDownload(track);
    }

    expect(fs.has(destination)).toBe(false);
    expect(track.offlineInfo).toBeUndefined();
    expect([...fs.keys()]).toEqual([streamCandidate]);
  }
);

it('publishes AAC through the same owner and saves the codec with the file', async () => {
  const manager = new DownloadManager();
  const track = newTrack();

  await manager.publishStreamingCache(track, streamCandidate, 5000, 0, 'aac');

  expect(track.offlineInfo?.isPlayableOffline()).toBe(true);
  expect(track.downloadedFileLocation()).toBe('file:///offline/track.m4a');
  expect(fs.get(track.downloadedFileLocation())).toBe('streamed bytes');
  expect(fs.has(destination)).toBe(false);
});

it.each(['ios', 'android'])('downloads M4A and saves the offline codec on %s', async (os) => {
  platform.OS = os;
  const manager = new DownloadManager();
  const url = 'https://audio.example/track.m4a?token=signed';
  const track = newTrack(url);
  const tmp = '/tmp/download.m4a';
  fs.set(`file://${tmp}`, 'downloaded AAC');
  const flushed = Promise.withResolvers<void>();
  const response = {
    path: () => tmp,
    flush: async () => {
      flushed.resolve();
    },
  };
  const transfer = Promise.resolve(response);
  fetchDownload.mockReturnValue(Object.assign(transfer, { progress: () => transfer }));

  await manager.downloadTrack(track);
  expect(fetchDownload).toHaveBeenCalledWith('GET', url);
  await flushed.promise;

  expect(validate).toHaveBeenCalledWith(response, tmp, 'aac');
  expect(track.offlineInfo?.isPlayableOffline()).toBe(true);
  expect(track.offlineInfo?.codec).toBe('aac');
  expect(fs.get(track.downloadedFileLocation())).toBe('downloaded AAC');
});
