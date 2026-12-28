import { expect, it, vi } from 'vitest';
import type { SourceTrack } from '@/relisten/realm/models/source_track';
import {
  SourceTrackOfflineInfoStatus,
  SourceTrackOfflineInfoType,
} from '@/relisten/realm/models/source_track_offline_info';
import { DownloadManager } from './download_manager';

const fetch = vi.hoisted(() => vi.fn(() => ({ progress: () => new Promise(() => {}) })));
vi.mock('react-native-blob-util', () => ({ default: { config: () => ({ fetch }) } }));
vi.mock('expo-file-system', () => ({ Paths: { cache: '/cache', join: () => '/cache/track' } }));
vi.mock('@/relisten/realm/schema', () => ({ realm: { write: (fn: () => void) => fn() } }));
vi.mock('@/relisten/realm/models/source_track', () => ({}));
vi.mock('@/relisten/events', () => ({ sharedStatsigClient: () => ({}) }));
vi.mock('@/relisten/util/logging', () => ({ log: { extend: () => ({ debug() {}, warn() {} }) } }));

it.each(['UserInitiated', 'StreamingCache'] as const)(
  'keeps a completed %s track playable when downloading the entire show',
  async (type) => {
    fetch.mockClear();
    const offlineInfo = {
      type: SourceTrackOfflineInfoType[type],
      status: SourceTrackOfflineInfoStatus.Succeeded,
      isPlayableOffline: () => true,
    };
    const track = {
      uuid: 'track',
      offlineInfo,
      supportsOfflineDownload: () => true,
      mp3Url: 'track.mp3',
      streamingUrl: () => 'track.mp3',
      downloadedFileLocation: () => '/offline/track.mp3',
    } as unknown as SourceTrack;

    await new DownloadManager().downloadTrack(track);

    expect(offlineInfo.status).toBe(SourceTrackOfflineInfoStatus.Succeeded);
    expect(offlineInfo.type).toBe(SourceTrackOfflineInfoType.UserInitiated);
    expect(fetch).not.toHaveBeenCalled();
  }
);
