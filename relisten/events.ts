import * as Updates from 'expo-updates';
import type { StatsigEvent } from '@statsig/client-core/src/StatsigEvent';
import type { SourceTrack } from '@/relisten/realm/models/source_track';
import { LogLevel, StatsigClientExpo } from '@statsig/expo-bindings';
import type { SourceTrackOfflineInfo } from '@/relisten/realm/models/source_track_offline_info';
import type { RelistenPlaybackError } from '@/modules/relisten-audio-player';
import type { CatalogRepairSummary } from '@/relisten/realm/catalog_startup_repair';

export const STATSIG_CLIENT_KEY = 'client-b2bL7VM28cjEBr7aVFNv8wOqa1STKtLyXD5MoCxA94f';

let _statsig: StatsigClientExpo | undefined = undefined;

/**
 * The Statsig environment tier this build reports. TestFlight binaries are
 * built for the `testflight` update channel and App Store binaries for
 * `production` (eas.json); an OTA never changes a binary's channel. Gates can
 * target a tier, so TestFlight can get features the App Store doesn't.
 */
function statsigEnvironmentTier(): 'development' | 'staging' | 'production' {
  if (__DEV__) {
    return 'development';
  }
  return Updates.channel === 'testflight' ? 'staging' : 'production';
}

export function sharedStatsigClient() {
  if (!_statsig) {
    _statsig = new StatsigClientExpo(
      STATSIG_CLIENT_KEY,
      {},
      { environment: { tier: statsigEnvironmentTier() }, logLevel: LogLevel.Debug }
    );
    _statsig.initializeAsync().then(() => {});
  }

  return _statsig;
}

export enum Events {
  TrackPlayback = 'track_playback',
  TrackPlaybackError = 'track_playback_error',
  TrackDownloadQueued = 'track_download_queued',
  TrackDownloadCompleted = 'track_download_completed',
  TrackDownloadFailure = 'track_download_failure',
  TrackDownloadIntegrity = 'track_download_integrity',
  DownloadsResumed = 'downloads_resumed',
  CatalogStartupRepair = 'catalog_startup_repair',
  PlaylistAction = 'playlist_action',
}

export type PlaylistAction = 'create' | 'add' | 'play' | 'shuffle';

/** One event for playlist use; the action says what happened and the value how many tracks. */
export function playlistActionEvent(action: PlaylistAction, trackCount: number): StatsigEvent {
  return {
    eventName: Events.PlaylistAction,
    value: trackCount,
    metadata: { action },
  };
}

export function catalogStartupRepairEvent(
  summary: CatalogRepairSummary,
  durationMs: number,
  repairVersion: number
): StatsigEvent {
  return {
    eventName: Events.CatalogStartupRepair,
    value:
      summary.restoredArtists +
      summary.repairedLinks +
      summary.tombstonedRows +
      summary.deletedLeafRows +
      summary.removedQueueEntries,
    metadata: {
      restoredArtists: summary.restoredArtists.toString(),
      repairedLinks: summary.repairedLinks.toString(),
      tombstonedRows: summary.tombstonedRows.toString(),
      deletedLeafRows: summary.deletedLeafRows.toString(),
      removedQueueEntries: summary.removedQueueEntries.toString(),
      durationMs: durationMs.toString(),
      repairVersion: repairVersion.toString(),
    },
  };
}

export function trackPlaybackEvent(sourceTrack: SourceTrack): StatsigEvent {
  return {
    eventName: Events.TrackPlayback,
    value: sourceTrack.uuid,
    metadata: {
      showUuid: sourceTrack.showUuid,
      artistUuid: sourceTrack.artistUuid,
    },
  };
}

export function trackPlaybackErrorEvent(
  sourceTrack?: SourceTrack,
  error?: RelistenPlaybackError
): StatsigEvent {
  return {
    eventName: Events.TrackPlaybackError,
    value: sourceTrack?.uuid,
    metadata: {
      showUuid: sourceTrack?.showUuid,
      artistUuid: sourceTrack?.artistUuid,
      errorKind: error?.kind,
      errorPlatform: error?.platform,
      httpStatus: error?.httpStatus?.toString(),
    },
  };
}

export function trackDownloadQueuedEvent(sourceTrack: SourceTrack): StatsigEvent {
  return {
    eventName: Events.TrackDownloadQueued,
    value: sourceTrack.uuid,
    metadata: {
      showUuid: sourceTrack.showUuid,
      artistUuid: sourceTrack.artistUuid,
      url: sourceTrack.streamingUrl(),
    },
  };
}

export function trackDownloadCompletedEvent(sourceTrack: SourceTrack): StatsigEvent {
  return {
    eventName: Events.TrackDownloadCompleted,
    value: sourceTrack.uuid,
    metadata: {
      showUuid: sourceTrack.showUuid,
      artistUuid: sourceTrack.artistUuid,
      url: sourceTrack.streamingUrl(),
    },
  };
}

export interface TrackDownloadIntegrityDetails {
  httpStatus?: number;
  contentLength?: number;
  contentType?: string;
  downloadedBytes: number;
  prefixProbe: string;
  md5Status: 'pending' | 'missing' | 'matched' | 'mismatched' | 'hashError';
}

export function trackDownloadIntegrityEvent(
  sourceTrack: SourceTrack,
  details: TrackDownloadIntegrityDetails
): StatsigEvent {
  return {
    eventName: Events.TrackDownloadIntegrity,
    value: sourceTrack.uuid,
    metadata: {
      showUuid: sourceTrack.showUuid,
      artistUuid: sourceTrack.artistUuid,
      url: sourceTrack.streamingUrl(),
      httpStatus: details.httpStatus?.toString(),
      contentLength: details.contentLength?.toString(),
      contentType: details.contentType,
      downloadedBytes: details.downloadedBytes.toString(),
      prefixProbe: details.prefixProbe,
      md5Status: details.md5Status,
    },
  };
}

export function trackDownloadFailureEvent(
  sourceTrack: SourceTrack,
  offlineInfo: SourceTrackOfflineInfo
): StatsigEvent {
  return {
    eventName: Events.TrackDownloadFailure,
    value: sourceTrack.uuid,
    metadata: {
      showUuid: sourceTrack.showUuid,
      artistUuid: sourceTrack.artistUuid,
      url: sourceTrack.streamingUrl(),
      errorInfo: offlineInfo?.errorInfo,
    },
  };
}

export function downloadsResumedEvent(downloadsResumedCount: number): StatsigEvent {
  return {
    eventName: Events.DownloadsResumed,
    value: downloadsResumedCount,
  };
}
