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
import { Realm } from '@realm/react';
import { Directory, File, Paths } from 'expo-file-system';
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
} from '@/relisten/offline/download_validation';

const logger = log.extend('offline');

interface DownloadTask {
  id: string;
  promise: StatefulPromise<FetchBlobResponse>;
}

export class DownloadManager {
  static SHARED_INSTANCE = new DownloadManager();
  static MAX_CONCURRENT_DOWNLOADS = 3;

  private remainingDownloadsListeners: Set<() => void> = new Set();
  private runningDownloadTasks = new Map<string, { cancel(): Promise<void> }>();
  private removingDownloadTasks: Set<string> = new Set<string>();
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
      logger.warn(`downloadTrack: ${sourceTrack.uuid} has no MP3 download.`);
      return;
    }

    if (
      sourceTrack.offlineInfo?.type === SourceTrackOfflineInfoType.StreamingCache &&
      sourceTrack.offlineInfo.isPlayableOffline()
    ) {
      realm.write(() => {
        sourceTrack.offlineInfo!.type = SourceTrackOfflineInfoType.UserInitiated;
      });
      return;
    }

    if (sourceTrack.offlineInfo) {
      if (sourceTrack.offlineInfo.type === SourceTrackOfflineInfoType.StreamingCache) {
        // Upgrade streaming cache to user download
        realm.write(() => {
          sourceTrack.offlineInfo!.type = SourceTrackOfflineInfoType.UserInitiated;
        });

        return;
      } else if (sourceTrack.offlineInfo.status !== SourceTrackOfflineInfoStatus.Failed) {
        logger.warn(
          `Source track already has offline info; skipping... ${sourceTrack.offlineInfo.status}`
        );
      }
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

  markCachedFileAsAvailableOffline(sourceTrack: SourceTrack, totalBytes: number) {
    if (!realm) {
      logger.error('markCachedFileAsOffline: No global Realm instance available.');
      return;
    }

    let offlineInfo: SourceTrackOfflineInfo | undefined = sourceTrack.offlineInfo;

    realm.write(() => {
      const d = new Date();

      if (!offlineInfo) {
        offlineInfo = new SourceTrackOfflineInfo(realm!, {
          sourceTrackUuid: sourceTrack.uuid,
          type: SourceTrackOfflineInfoType.StreamingCache,
          queuedAt: d,
          status: SourceTrackOfflineInfoStatus.Succeeded,
          totalBytes,
          downloadedBytes: totalBytes,
          percent: 1,
          completedAt: d,
        });

        sourceTrack.offlineInfo = offlineInfo;
      } else if (offlineInfo.status !== SourceTrackOfflineInfoStatus.Succeeded) {
        // if it had been previously queued but streaming cache completed it mark it as completed
        offlineInfo.status = SourceTrackOfflineInfoStatus.Succeeded;
        offlineInfo.totalBytes = totalBytes;
        offlineInfo.downloadedBytes = totalBytes;
        offlineInfo.percent = 1;
        offlineInfo.completedAt = d;
      }
    });

    this.emitRemainingDownloadsChanged();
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
    return (
      this.runningDownloadTasks.has(sourceTrack.uuid) ||
      this.removingDownloadTasks.has(sourceTrack.uuid)
    );
  }

  private availableDownloadSlots() {
    return DownloadManager.MAX_CONCURRENT_DOWNLOADS - this.runningDownloadTasks.size;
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

      const task = this.createDownloadTask(queuedDownload.sourceTrack, queuedDownload);
      if (task) {
        createdTasks.add(task.id);
      }
    }

    logger.debug(`Started createdTasks=${createdTasks.size} new download tasks`);

    return createdTasks;
  }

  private createDownloadTask(sourceTrack: SourceTrack, offlineInfo: SourceTrackOfflineInfo) {
    const downloadUrl = sourceTrack.mp3Url && sourceTrack.streamingUrl();
    if (!downloadUrl) {
      const errorInfo = 'This source track has no MP3 download.';
      logger.warn(`createDownloadTask: ${sourceTrack.uuid} has no MP3 download.`);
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

    logger.debug(
      `creating DownloadTask; sourceTrack.uuid=${sourceTrack.uuid}: mp3Url=${downloadUrl}`
    );

    // Blob Util keeps partial bytes beside this stable cache path. Only move a
    // validated, complete track to the offline library.
    const id = sourceTrack.uuid;
    const task = {
      id,
      promise: ReactNativeBlobUtil.config({
        path: downloadCachePath(id),
        resumable: true,
        timeout: 30 * 1000,
      }).fetch('GET', downloadUrl),
    };
    const finished = this.attachDownloadHandlers(realm!, sourceTrack, offlineInfo, task);
    this.runningDownloadTasks.set(id, {
      cancel: async () => {
        await task.promise
          .cancel()
          .catch((error) => logger.warn('Could not cancel download', error));
        // A transfer can already be validating or moving its file when removed.
        await finished;
      },
    });

    realm!.write(() => {
      logger.debug(
        `${offlineInfo.sourceTrackUuid}: begin -> ${sourceTrack.downloadedFileLocation()}`
      );

      offlineInfo.status = SourceTrackOfflineInfoStatus.Downloading;
      offlineInfo.startedAt = new Date();
      offlineInfo.completedAt = undefined;
      offlineInfo.downloadedBytes = 0;
      offlineInfo.totalBytes = 0;
      offlineInfo.percent = 0;
    });

    this.emitRemainingDownloadsChanged();
    return task;
  }

  async removeAllPendingDownloads() {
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
    uuids.forEach((uuid) => this.removingDownloadTasks.add(uuid));

    try {
      await Promise.all(uuids.map((id) => this.runningDownloadTasks.get(id)?.cancel()));
      for (const track of tracks) {
        if (!track.isValid()) continue;
        deleteDownloadedFile(track.downloadedFileLocation());
        if (track.offlineInfo?.status !== SourceTrackOfflineInfoStatus.Succeeded) {
          const path = downloadCachePath(track.uuid);
          // A failed or interrupted transfer may no longer have a live task.
          for (const suffix of ['', '.part', '.part.json']) {
            deleteDownloadedFile(`file://${path}${suffix}`);
          }
        }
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
    await this.maybeStartQueuedDownloads();
  }

  async resumeExistingDownloads() {
    if (!realm) {
      logger.error('downloadTrack: No global Realm instance available.');
      return;
    }

    // these are downloads that were in progress when the app was killed
    const stuckDownloads = realm
      .objects(SourceTrackOfflineInfo)
      .filtered('status == $0', SourceTrackOfflineInfoStatus.Downloading)
      .filter(
        (info) =>
          !this.runningDownloadTasks.has(info.sourceTrackUuid) &&
          !this.removingDownloadTasks.has(info.sourceTrackUuid)
      );

    if (stuckDownloads.length > 0) {
      this.statsig.logEvent(downloadsResumedEvent(stuckDownloads.length));

      realm.write(() => {
        for (const stuckDownload of stuckDownloads) {
          stuckDownload.status = SourceTrackOfflineInfoStatus.Queued;
          stuckDownload.startedAt = undefined;
        }
      });
    }

    const restartedTaskIds = await this.maybeStartQueuedDownloads();

    logger.info(`Restarted ${restartedTaskIds.size} downloads from orphaned offline info.`);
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
    if (bytesTotal <= 0) return;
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
    validationResult: DownloadValidationResult
  ) {
    const eventBase = trackDownloadIntegrityEvent(sourceTrack, {
      ...validationResult,
      md5Status: 'pending',
    });
    const expectedMd5 = sourceTrack.mp3Md5;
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
    const currentDownload = () =>
      !this.removingDownloadTasks.has(downloadTask.id) &&
      offlineInfo.isValid() &&
      offlineInfo.status === SourceTrackOfflineInfoStatus.Downloading
        ? offlineInfo
        : undefined;

    return downloadTask.promise
      .progress({ count: 10, interval: 500 }, (received, total) => {
        const oi = currentDownload();

        if (!oi) {
          return;
        }

        this.writeProgress(realm, oi, downloadTask, {
          bytesDownloaded: received,
          bytesTotal: total,
        });
      })
      .then(async (res) => {
        const dest = sourceTrack.downloadedFileLocation().replace('file://', '');
        const path = res.path()?.replace('file://', '');
        if (!path) throw new Error('The download did not return a file');
        let validationResult: DownloadValidationResult;

        try {
          validationResult = await validateCompletedDownloadResponse(res.info(), path);

          if (!currentDownload()) {
            await res.flush();
            return;
          }
          new Directory(OFFLINE_DIRECTORY).create({ intermediates: true, idempotent: true });

          await ReactNativeBlobUtil.fs.mv(path, dest);
        } catch (error) {
          await res.flush().catch((e) => log.warn(`Failed to flush temporary download ${path}`, e));
          throw error;
        }

        const oi = currentDownload();

        if (!oi) {
          return;
        }

        realm.write(() => {
          logger.debug(`${downloadTask.id}: done`);
          oi.status = SourceTrackOfflineInfoStatus.Succeeded;
          oi.completedAt = new Date();
          oi.totalBytes = validationResult.contentLength ?? validationResult.downloadedBytes;
          oi.downloadedBytes = validationResult.downloadedBytes;
          oi.percent = 1.0;
          oi.errorInfo = undefined;
        });

        this.emitRemainingDownloadsChanged();

        this.statsig.logEvent(trackDownloadCompletedEvent(sourceTrack));
        this.logTrackDownloadIntegrityAsync(sourceTrack, dest, validationResult);
      })
      .catch((error) => {
        const oi = currentDownload();

        if (!oi) {
          return;
        }

        realm.write(() => {
          const errorInfo = stringifyDownloadError(error);

          logger.debug(`${downloadTask.id}: error; ${errorInfo}`);

          oi.errorInfo = errorInfo;
          oi.status = SourceTrackOfflineInfoStatus.Failed;
          oi.completedAt = new Date();
        });

        this.statsig.logEvent(trackDownloadFailureEvent(sourceTrack, oi));
      })
      .finally(() => {
        this.runningDownloadTasks.delete(downloadTask.id);
        if (!this.removingDownloadTasks.has(downloadTask.id)) {
          void this.maybeStartQueuedDownloads();
        }
      });
  }
}

/** The tracks behind these offline infos, copied out before any are deleted. */
function tracksOf(offlineInfos: Iterable<SourceTrackOfflineInfo>): SourceTrack[] {
  return [...offlineInfos].map((offlineInfo) => offlineInfo.sourceTrack).filter(Boolean);
}

function downloadCachePath(uuid: string) {
  return Paths.join(Paths.cache, `relisten-download-${uuid}`).replace('file://', '');
}

function deleteDownloadedFile(uri: string) {
  try {
    const downloadedFile = new File(uri);
    if (downloadedFile.exists) {
      downloadedFile.delete();
    }
  } catch {
    // A missing or unreadable file leaves nothing to delete.
  }
}
