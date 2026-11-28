import {
  OFFLINE_DIRECTORIES_LEGACY,
  OFFLINE_DIRECTORY,
  SourceTrack,
} from '@/relisten/realm/models/source_track';
import {
  SourceTrackOfflineInfo,
  SourceTrackOfflineInfoStatus,
  SourceTrackOfflineInfoType,
} from '@/relisten/realm/models/source_track_offline_info';
import { realm } from '@/relisten/realm/schema';
import { log } from '@/relisten/util/logging';
import { isM4AUrl } from '@/relisten/player/audio_source';
import { Realm } from '@realm/react';
import type { RelistenAudioCodec } from '@/modules/relisten-audio-player';
import { Directory, File, Paths } from 'expo-file-system';
import { v4 as uuid } from 'uuid';
import ReactNativeBlobUtil, { FetchBlobResponse, StatefulPromise } from 'react-native-blob-util';
import { StatsigClientExpo } from '@statsig/expo-bindings';
import {
  downloadsResumedEvent,
  sharedStatsigClient,
  trackDownloadCompletedEvent,
  trackDownloadFailureEvent,
  trackDownloadIntegrityEvent,
  // trackDownloadQueuedEvent,
} from '@/relisten/events';
import {
  checkExpectedDownloadMd5,
  DownloadValidationResult,
  stringifyDownloadError,
  validateCompletedDownloadResponse,
  validateOfflineFile,
} from '@/relisten/offline/download_validation';

const logger = log.extend('offline');

interface DownloadTask {
  id: string;
  codec: RelistenAudioCodec;
  promise: StatefulPromise<FetchBlobResponse>;
}

export class DownloadManager {
  static SHARED_INSTANCE = new DownloadManager();
  static MAX_CONCURRENT_DOWNLOADS = 3;

  private remainingDownloadsListeners: Set<() => void> = new Set();
  private runningDownloadTasks: DownloadTask[] = [];
  private pendingDownloadTasks: Set<string> = new Set<string>();
  private removingDownloadTasks: Set<string> = new Set<string>();
  private cacheGenerations = new Map<string, number>();
  private statsig: StatsigClientExpo = sharedStatsigClient();

  subscribeRemainingDownloads = (listener: () => void) => {
    this.remainingDownloadsListeners.add(listener);

    return () => {
      this.remainingDownloadsListeners.delete(listener);
    };
  };

  async downloadTrack(sourceTrack: SourceTrack) {
    if (!realm) {
      logger.error('downloadTrack: No global Realm instance available.');
      return;
    }

    if (!sourceTrack.supportsOfflineDownload()) {
      logger.warn(`downloadTrack: ${sourceTrack.uuid} has no supported download.`);
      return;
    }

    const existing = sourceTrack.offlineInfo;
    if (existing?.isPlayableOffline() && new File(sourceTrack.downloadedFileLocation()).exists) {
      if (existing.type === SourceTrackOfflineInfoType.StreamingCache) {
        realm.write(() => {
          existing.type = SourceTrackOfflineInfoType.UserInitiated;
        });
      }
      return;
    }

    let offlineInfo: SourceTrackOfflineInfo | undefined = sourceTrack.offlineInfo;

    if (!offlineInfo) {
      realm.write(() => {
        offlineInfo = new SourceTrackOfflineInfo(realm!, {
          sourceTrackUuid: sourceTrack.uuid,
          queuedAt: new Date(),
          status: SourceTrackOfflineInfoStatus.Queued,
          type: SourceTrackOfflineInfoType.UserInitiated,
        });

        sourceTrack.offlineInfo = offlineInfo;
      });

      this.emitRemainingDownloadsChanged();

      // this.statsig.logEvent(trackDownloadQueuedEvent(sourceTrack));
    } else if (offlineInfo.status !== SourceTrackOfflineInfoStatus.Succeeded) {
      this.emitRemainingDownloadsChanged();
    }

    await this.maybeCreateDownloadTask(sourceTrack, offlineInfo!);
  }

  offlineCacheGeneration(sourceUuid: string) {
    return this.cacheGenerations.get(sourceUuid) ?? 0;
  }

  async publishStreamingCache(
    sourceTrack: SourceTrack,
    candidateUri: string,
    totalBytes: number,
    generation: number,
    codec: RelistenAudioCodec = 'mp3'
  ) {
    const activeRealm = realm;
    if (!activeRealm || !sourceTrack.isValid()) {
      return;
    }
    const sourceUuid = sourceTrack.uuid;
    if (this.offlineCacheGeneration(sourceUuid) !== generation) {
      return;
    }

    const directory = new Directory(OFFLINE_DIRECTORY);
    const stagingUri = Paths.join(directory, `.cache-publish-${uuid()}`);
    try {
      directory.create({ intermediates: true, idempotent: true });
      await new File(candidateUri).copy(new File(stagingUri));
      const result = await validateOfflineFile(
        stagingUri.replace('file://', ''),
        { contentLength: totalBytes },
        codec
      );
      if (realm === activeRealm && this.offlineCacheGeneration(sourceUuid) === generation) {
        this.publishOffline(
          activeRealm,
          sourceTrack,
          stagingUri,
          result,
          SourceTrackOfflineInfoType.StreamingCache,
          codec
        );
      }
    } catch (error) {
      logger.warn('Could not publish streaming cache', error);
    } finally {
      const staged = new File(stagingUri);
      if (staged.exists) {
        staged.delete();
      }
    }
  }

  /** File installation and the Realm write are synchronous so Remove cannot interleave. */
  private publishOffline(
    activeRealm: Realm,
    sourceTrack: SourceTrack,
    stagedUri: string,
    result: DownloadValidationResult,
    type: SourceTrackOfflineInfoType,
    codec: RelistenAudioCodec
  ) {
    if (realm !== activeRealm || !sourceTrack.isValid()) {
      return false;
    }

    if (
      sourceTrack.offlineInfo?.isPlayableOffline() &&
      new File(sourceTrack.downloadedFileLocation()).exists
    ) {
      return false;
    }

    const dest = new File(sourceTrack.downloadedFileLocation(codec));
    new Directory(OFFLINE_DIRECTORY).create({ intermediates: true, idempotent: true });
    if (dest.exists) {
      dest.delete();
    }
    new File(stagedUri).moveSync(dest);

    try {
      activeRealm.write(() => {
        const completedAt = new Date();
        const completion = {
          status: SourceTrackOfflineInfoStatus.Succeeded,
          codec,
          totalBytes: result.contentLength ?? result.downloadedBytes,
          downloadedBytes: result.downloadedBytes,
          percent: 1,
          completedAt,
        };
        if (sourceTrack.offlineInfo) {
          Object.assign(sourceTrack.offlineInfo, completion, { errorInfo: undefined });
        } else {
          sourceTrack.offlineInfo = new SourceTrackOfflineInfo(activeRealm, {
            sourceTrackUuid: sourceTrack.uuid,
            type,
            queuedAt: completedAt,
            ...completion,
          });
        }
      });
    } catch (error) {
      dest.delete();
      throw error;
    }

    this.emitRemainingDownloadsChanged();
    return true;
  }

  private maybeCreateDownloadTask(sourceTrack: SourceTrack, offlineInfo: SourceTrackOfflineInfo) {
    const slotsRemaining = this.availableDownloadSlots();

    if (slotsRemaining <= 0) {
      logger.debug(`No available download slot; slotsRemaining=${slotsRemaining}`);
      return null;
    }

    if (this.isPendingOrDownloading(sourceTrack)) {
      logger.debug(`${sourceTrack.uuid} is already pending or downloading`);
      return null;
    }

    return this.createDownloadTask(sourceTrack, offlineInfo);
  }

  private isPendingOrDownloading(sourceTrack: SourceTrack) {
    if (this.pendingDownloadTasks.has(sourceTrack.uuid)) {
      return true;
    }

    for (const task of this.runningDownloadTasks) {
      if (task.id === sourceTrack.uuid) {
        return true;
      }
    }

    return false;
  }

  private availableDownloadSlots() {
    return (
      DownloadManager.MAX_CONCURRENT_DOWNLOADS -
      this.runningDownloadTasks.length -
      this.pendingDownloadTasks.size
    );
  }

  private async maybeStartQueuedDownloads() {
    const createdTasks = new Set<string>();

    if (!realm) {
      logger.error('maybeStartNextDownloadTasks: No global Realm instance available.');
      return createdTasks;
    }

    if (this.availableDownloadSlots() <= 0) {
      return createdTasks;
    }

    const queuedDownloads = realm
      .objects(SourceTrackOfflineInfo)
      .filtered('status == $0', SourceTrackOfflineInfoStatus.Queued)
      .sorted('queuedAt')
      .slice(0, this.availableDownloadSlots());

    for (const queuedDownload of queuedDownloads) {
      if (this.isPendingOrDownloading(queuedDownload.sourceTrack)) {
        logger.debug(`${queuedDownload.sourceTrack.uuid} is already pending or downloading`);
        continue;
      }

      const task = await this.createDownloadTask(queuedDownload.sourceTrack, queuedDownload);
      if (task) {
        createdTasks.add(task.id);
      }
    }

    logger.debug(`Started createdTasks=${createdTasks.size} new download tasks`);

    return createdTasks;
  }

  private async createDownloadTask(sourceTrack: SourceTrack, offlineInfo: SourceTrackOfflineInfo) {
    const downloadUrl = sourceTrack.supportsOfflineDownload() && sourceTrack.streamingUrl();
    if (!downloadUrl) {
      const errorInfo = 'This source track has no supported download.';
      logger.warn(`createDownloadTask: ${sourceTrack.uuid} has no supported download.`);
      if (realm && offlineInfo.isValid()) {
        realm.write(() => {
          offlineInfo.status = SourceTrackOfflineInfoStatus.Failed;
          offlineInfo.completedAt = new Date();
          offlineInfo.errorInfo = errorInfo;
        });
      }
      this.emitRemainingDownloadsChanged();
      return;
    }

    const codec = isM4AUrl(downloadUrl) ? 'aac' : 'mp3';
    logger.debug(`creating DownloadTask; sourceTrack.uuid=${sourceTrack.uuid}: codec=${codec}`);

    this.emitRemainingDownloadsChanged();
    this.pendingDownloadTasks.add(sourceTrack.uuid);
    const task: DownloadTask = {
      id: sourceTrack.uuid,
      codec,
      promise: ReactNativeBlobUtil.config({
        fileCache: true,
        Progress: { interval: 500, count: 10 },
        timeout: 30 * 1000,
      }).fetch('GET', downloadUrl),
    };

    // Ensure that when we call `.cancel()` later it does not throw an unhandled promise rejection error
    task.promise.catch((error) => {
      logger.info(`ReactNativeBlobUtil promise error: ${JSON.stringify(error)}`);
    });

    this.pendingDownloadTasks.delete(sourceTrack.uuid);
    this.runningDownloadTasks.push(task);

    realm!.write(() => {
      logger.debug(
        `${offlineInfo.sourceTrackUuid}: begin -> ${sourceTrack.downloadedFileLocation(codec)}`
      );

      offlineInfo.status = SourceTrackOfflineInfoStatus.Downloading;
      offlineInfo.startedAt = new Date();
    });

    this.attachDownloadHandlers(realm!, sourceTrack, offlineInfo!, task);

    return task;
  }

  async removeAllPendingDownloads() {
    // stop all active downloads
    for (const downloadTask of this.runningDownloadTasks) {
      downloadTask.promise.cancel();

      // no need to remove from the array because cancelling will cause the failure handler to remove it
    }

    if (realm) {
      const offlineInfos = realm
        .objects(SourceTrackOfflineInfo)
        .filtered('status != $0', SourceTrackOfflineInfoStatus.Succeeded);

      await this.removeDownloads(tracksOf(offlineInfos));
    }
  }

  async removeAllDownloads() {
    await this.removeAllPendingDownloads();

    if (realm) {
      await this.removeDownloads(tracksOf(realm.objects(SourceTrackOfflineInfo)));
    }
  }

  async removeAllLegacyDownloads() {
    for (const legacyPath of OFFLINE_DIRECTORIES_LEGACY) {
      // delete file, if it exists
      try {
        const legacyInfo = Paths.info(legacyPath);
        if (!legacyInfo.exists) {
          continue;
        }

        if (legacyInfo.isDirectory) {
          new Directory(legacyPath).delete();
        } else {
          new File(legacyPath).delete();
        }
      } catch {
        /* empty */
      }
    }
  }

  async retryFailedDownloads() {
    if (realm) {
      const offlineInfos = realm
        .objects(SourceTrackOfflineInfo)
        .filtered('status == $0', SourceTrackOfflineInfoStatus.Failed);

      realm.write(() => {
        for (const offlineInfo of offlineInfos) {
          offlineInfo.status = SourceTrackOfflineInfoStatus.Queued;
          offlineInfo.completedAt = undefined;
        }
      });

      await this.maybeStartQueuedDownloads();
    }
  }

  async removeDownload(sourceTrack: SourceTrack) {
    await this.removeDownloads([sourceTrack]);
  }

  /**
   * Cancels and deletes several tracks' downloads, then clears their offline
   * info in one Realm write. One write means screens re-render once, not once
   * per track; a playlist or show can hold hundreds.
   */
  async removeDownloads(sourceTracks: ReadonlyArray<SourceTrack>) {
    const tracks = sourceTracks.filter((track) => {
      if (this.removingDownloadTasks.has(track.uuid)) {
        logger.debug(`${track.uuid} is already being removed`);
        return false;
      }

      return true;
    });

    if (tracks.length === 0) {
      return;
    }

    const uuids = tracks.map((track) => track.uuid);
    uuids.forEach((uuid) => {
      this.removingDownloadTasks.add(uuid);
      this.cacheGenerations.set(uuid, this.offlineCacheGeneration(uuid) + 1);
    });

    try {
      for (const track of tracks) {
        const task = this.downloadTaskById(track.uuid);

        if (task) {
          this.releaseDownloadTask(task);
          task.promise.cancel();
        }

        deleteDownloadedFile(track);
      }

      realm?.write(() => {
        for (const track of tracks) {
          if (!track.isValid()) {
            continue;
          }

          const offlineInfo = track.offlineInfo;

          track.offlineInfo = undefined;
          if (offlineInfo?.isValid()) {
            realm!.delete(offlineInfo);
          }
        }
      });
    } finally {
      this.emitRemainingDownloadsChanged();
      uuids.forEach((uuid) => this.removingDownloadTasks.delete(uuid));
    }
  }

  async resumeExistingDownloads() {
    if (!realm) {
      logger.error('downloadTrack: No global Realm instance available.');
      return;
    }

    // these are downloads that were in progress when the app was killed
    const stuckDownloads = realm
      .objects(SourceTrackOfflineInfo)
      .filtered('status == $0', SourceTrackOfflineInfoStatus.Downloading);

    if (stuckDownloads.length > 0) {
      this.statsig.logEvent(downloadsResumedEvent(stuckDownloads.length));

      realm.write(() => {
        for (const stuckDownload of stuckDownloads) {
          stuckDownload.status = SourceTrackOfflineInfoStatus.Queued;
          stuckDownload.completedAt = undefined;
          stuckDownload.startedAt = undefined;
          stuckDownload.totalBytes = 0;
          stuckDownload.downloadedBytes = 0;
          stuckDownload.percent = 0;
        }
      });
    }

    const restartedTaskIds = await this.maybeStartQueuedDownloads();

    logger.info(`Restarted ${restartedTaskIds.size} downloads from orphaned offline info.`);
  }

  private releaseDownloadTask(task: DownloadTask) {
    const index = this.runningDownloadTasks.indexOf(task);
    if (index !== -1) {
      this.runningDownloadTasks.splice(index, 1);
    }
  }

  private downloadTaskById(id: string) {
    for (const task of this.runningDownloadTasks) {
      if (task.id === id) {
        return task;
      }
    }
  }

  private emitRemainingDownloadsChanged() {
    for (const listener of this.remainingDownloadsListeners) {
      listener();
    }
  }

  private writeProgress(
    realm: Realm,
    offlineInfo: SourceTrackOfflineInfo,
    downloadTask: DownloadTask,
    { bytesDownloaded, bytesTotal }: { bytesDownloaded: number; bytesTotal: number }
  ) {
    const percent = bytesDownloaded / bytesTotal;

    if (percent - offlineInfo.percent >= 0.1) {
      realm.write(() => {
        logger.debug(`${downloadTask.id}: progress; ${Math.floor(percent * 100)}`);

        offlineInfo.downloadedBytes = bytesDownloaded;
        offlineInfo.totalBytes = bytesTotal;
        offlineInfo.percent = percent;
      });
    }
  }

  private logTrackDownloadIntegrityAsync(
    sourceTrack: SourceTrack,
    path: string,
    validationResult: DownloadValidationResult,
    codec: RelistenAudioCodec
  ) {
    const eventBase = trackDownloadIntegrityEvent(sourceTrack, {
      ...validationResult,
      md5Status: 'pending',
    });
    const expectedMd5 = codec === 'mp3' ? sourceTrack.mp3Md5 : undefined;
    const sourceTrackUuid = sourceTrack.uuid;

    checkExpectedDownloadMd5(expectedMd5, path, sourceTrackUuid)
      .then((md5Status) => {
        this.statsig.logEvent({
          ...eventBase,
          metadata: {
            ...eventBase.metadata,
            md5Status,
          },
        });
      })
      .catch((error) => {
        logger.warn(`Could not log download integrity; sourceTrack.uuid=${sourceTrackUuid}`, error);
      });
  }

  private attachDownloadHandlers(
    realm: Realm,
    sourceTrack: SourceTrack,
    offlineInfo: SourceTrackOfflineInfo,
    downloadTask: DownloadTask
  ) {
    const currentOfflineInfo = () =>
      this.runningDownloadTasks.includes(downloadTask) &&
      offlineInfo.isValid() &&
      offlineInfo.status === SourceTrackOfflineInfoStatus.Downloading
        ? offlineInfo
        : undefined;

    downloadTask.promise
      .progress({ count: 10, interval: 500 }, (received, total) => {
        const oi = currentOfflineInfo();

        if (!oi) {
          return;
        }

        this.writeProgress(realm, oi, downloadTask, {
          bytesDownloaded: Number(received),
          bytesTotal: Number(total),
        });
      })
      .then(async (res) => {
        const path = res.path().replace('file://', '');
        const stagedUri = `file://${path}`;
        try {
          const result = await validateCompletedDownloadResponse(res, path, downloadTask.codec);
          if (
            currentOfflineInfo() &&
            this.publishOffline(
              realm,
              sourceTrack,
              stagedUri,
              result,
              SourceTrackOfflineInfoType.UserInitiated,
              downloadTask.codec
            )
          ) {
            this.statsig.logEvent(trackDownloadCompletedEvent(sourceTrack));
            this.logTrackDownloadIntegrityAsync(
              sourceTrack,
              sourceTrack.downloadedFileLocation().replace('file://', ''),
              result,
              downloadTask.codec
            );
          }
        } finally {
          try {
            await res.flush();
          } catch (error) {
            log.warn('Could not flush temporary download', error);
          }
        }
      })
      .catch((error) => {
        log.warn(`error downloading ${downloadTask.id}`, error);

        const oi = currentOfflineInfo();

        if (!oi) {
          return;
        }

        realm.write(() => {
          const errorInfo = stringifyDownloadError(error);

          logger.debug(`${downloadTask.id}: error; ${errorInfo}`);

          oi.errorInfo = errorInfo;

          if (!oi.errorInfo) {
            // first failure, let it try again
            oi.status = SourceTrackOfflineInfoStatus.Queued;
            oi.startedAt = undefined;
          } else {
            oi.status = SourceTrackOfflineInfoStatus.Failed;
            oi.completedAt = new Date();
          }
        });

        this.statsig.logEvent(trackDownloadFailureEvent(sourceTrack, oi));
      })
      .finally(() => {
        this.releaseDownloadTask(downloadTask);
        void this.maybeStartQueuedDownloads();
      });
  }
}

/** The tracks behind these offline infos, copied out before any are deleted. */
function tracksOf(offlineInfos: Iterable<SourceTrackOfflineInfo>): SourceTrack[] {
  return [...offlineInfos].map((offlineInfo) => offlineInfo.sourceTrack).filter(Boolean);
}

function deleteDownloadedFile(sourceTrack: SourceTrack) {
  try {
    const downloadedFile = new File(sourceTrack.downloadedFileLocation());
    if (downloadedFile.exists) {
      downloadedFile.delete();
    }
  } catch {
    // A missing or unreadable file leaves nothing to delete.
  }
}
