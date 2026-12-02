import Realm from 'realm';
import { log } from '@/relisten/util/logging';
import { Artist } from '@/relisten/realm/models/artist';
import { Year } from '@/relisten/realm/models/year';
import { Show } from '@/relisten/realm/models/show';
import { Song } from '@/relisten/realm/models/song';
import { Source } from '@/relisten/realm/models/source';
import { SourceSet } from '@/relisten/realm/models/source_set';
import { SourceTrack } from '@/relisten/realm/models/source_track';
import {
  SourceTrackOfflineInfo,
  SourceTrackOfflineInfoStatus,
} from '@/relisten/realm/models/source_track_offline_info';
import { replayAccountPlayFeeds } from '@/relisten/history/play_history_rows';
import { PlaybackHistoryEntry } from '@/relisten/realm/models/history/playback_history_entry';
import { PlayerState } from '@/relisten/realm/models/player_state';
import { catalogStartupRepairEvent, sharedStatsigClient } from '@/relisten/events';

const logger = log.extend('catalog-startup-repair');

export interface CatalogRepairSummary {
  restoredArtists: number;
  repairedLinks: number;
  tombstonedRows: number;
  deletedLeafRows: number;
  removedQueueEntries: number;
}

export const CATALOG_STARTUP_REPAIR_VERSION = 2;

export class CatalogStartupRepairState extends Realm.Object<CatalogStartupRepairState> {
  static schema: Realm.ObjectSchema = {
    name: 'CatalogStartupRepairState',
    primaryKey: 'version',
    properties: {
      version: 'int',
      completedAt: 'date',
    },
  };

  version!: number;
  completedAt!: Date;
}

type RepairableFavorite = Show | Source | SourceTrack;

function tombstoneIrreparableRow(row: RepairableFavorite, deletedAt: Date) {
  const newlyTombstoned = row.deletedAt == null;

  row.deletedAt ??= deletedAt;
  row.isFavorite = false;

  return newlyTombstoned;
}

function removeIrreparableTracksFromSourceSets(realm: Realm, trackUuids: ReadonlySet<string>) {
  if (trackUuids.size === 0) {
    return;
  }

  const matchingSourceSets = realm
    .objects(SourceSet)
    .filtered('ANY sourceTracks.uuid IN $0', [...trackUuids])
    .snapshot();

  // One native query finds every affected parent. Mutate each matching List backwards so Realm
  // never has to reinsert its healthy members.
  for (const sourceSet of matchingSourceSets) {
    for (let index = sourceSet.sourceTracks.length - 1; index >= 0; index -= 1) {
      if (trackUuids.has(sourceSet.sourceTracks[index].uuid)) {
        sourceSet.sourceTracks.remove(index);
      }
    }
  }
}

function removeIrreparableShowsFromSongs(realm: Realm, showUuids: ReadonlySet<string>) {
  if (showUuids.size === 0) {
    return;
  }

  const showUuidList = [...showUuids];
  const matchingSongs = realm
    .objects(Song)
    .filtered('ANY shows.uuid IN $0', showUuidList)
    .snapshot();

  for (const song of matchingSongs) {
    const showsToRemove = song.shows.filtered('uuid IN $0', showUuidList).snapshot();
    for (const show of showsToRemove) {
      song.shows.delete(show);
    }
  }
}

/**
 * Repairs damage left by older builds that physically deleted linked catalog rows.
 *
 * This is deliberately an explicit list of the links the app treats as required. Keep it close
 * to the Realm schemas: adding a generic graph walker would make startup behavior harder to audit.
 */
export function repairCatalogAtStartup(realm: Realm): CatalogRepairSummary {
  const summary: CatalogRepairSummary = {
    restoredArtists: 0,
    repairedLinks: 0,
    tombstonedRows: 0,
    deletedLeafRows: 0,
    removedQueueEntries: 0,
  };
  if (realm.objectForPrimaryKey(CatalogStartupRepairState, CATALOG_STARTUP_REPAIR_VERSION)) {
    return summary;
  }

  const startedAt = Date.now();
  const repairDate = new Date();

  realm.write(() => {
    const userInteractedDeletedArtists = realm
      .objects(Artist)
      .filtered(
        'deletedAt != nil AND (isFavorite == true OR SUBQUERY(sourceTracks, $track, $track.offlineInfo.status == $0).@count > 0)',
        SourceTrackOfflineInfoStatus.Succeeded
      )
      .snapshot();

    for (const artist of userInteractedDeletedArtists) {
      if (artist.isAutomaticallyCreated()) {
        artist.deletedAt = undefined;
        summary.restoredArtists += 1;
      }
    }

    const irreparableShowUuids = new Set<string>();
    const irreparableSourceUuids = new Set<string>();
    const irreparableTrackUuids = new Set<string>();
    const offlineInfoUuidsToDelete = new Set<string>();

    // Tombstones are permanent, so startup repair only processes active legacy damage once.
    // Snapshot each query because repaired rows leave its live result set.
    for (const show of Array.from(
      realm.objects(Show).filtered('deletedAt == nil AND artist == nil')
    )) {
      const artist = realm.objectForPrimaryKey(Artist, show.artistUuid);
      if (artist) {
        show.artist = artist;
        summary.repairedLinks += 1;
      } else {
        if (tombstoneIrreparableRow(show, repairDate)) {
          summary.tombstonedRows += 1;
        }
        irreparableShowUuids.add(show.uuid);
      }
    }

    for (const source of Array.from(
      realm.objects(Source).filtered('deletedAt == nil AND artist == nil')
    )) {
      const artist = realm.objectForPrimaryKey(Artist, source.artistUuid);
      if (artist) {
        source.artist = artist;
        summary.repairedLinks += 1;
      } else {
        if (tombstoneIrreparableRow(source, repairDate)) {
          summary.tombstonedRows += 1;
        }
        irreparableSourceUuids.add(source.uuid);
      }
    }

    const sourceTracksWithMissingLinks = Array.from(
      realm
        .objects(SourceTrack)
        .filtered(
          'deletedAt == nil AND (artist == nil OR year == nil OR show == nil OR source == nil)'
        )
    );

    for (const track of sourceTracksWithMissingLinks) {
      const artist = track.artist ?? realm.objectForPrimaryKey(Artist, track.artistUuid);
      const show = track.show ?? realm.objectForPrimaryKey(Show, track.showUuid);
      const source = track.source ?? realm.objectForPrimaryKey(Source, track.sourceUuid);
      const year =
        track.year ?? (show?.yearUuid ? realm.objectForPrimaryKey(Year, show.yearUuid) : undefined);

      if (!artist || !show || !source || (show.yearUuid && !year)) {
        if (tombstoneIrreparableRow(track, repairDate)) {
          summary.tombstonedRows += 1;
        }
        irreparableTrackUuids.add(track.uuid);
        if (track.offlineInfo) {
          offlineInfoUuidsToDelete.add(track.offlineInfo.sourceTrackUuid);
        }
        continue;
      }

      if (!track.artist) {
        track.artist = artist;
        summary.repairedLinks += 1;
      }
      if (!track.show) {
        track.show = show;
        summary.repairedLinks += 1;
      }
      if (!track.source) {
        track.source = source;
        summary.repairedLinks += 1;
      }
      if (!track.year && year) {
        track.year = year;
        summary.repairedLinks += 1;
      }
    }

    removeIrreparableShowsFromSongs(realm, irreparableShowUuids);
    removeIrreparableTracksFromSourceSets(realm, irreparableTrackUuids);

    const malformedHistory = realm
      .objects(PlaybackHistoryEntry)
      .filtered('sourceTrack == nil OR artist == nil OR show == nil OR source == nil');
    const historyUuidsToDelete = new Set(Array.from(malformedHistory, (entry) => entry.uuid));

    if (irreparableShowUuids.size > 0) {
      for (const entry of realm
        .objects(PlaybackHistoryEntry)
        .filtered('show.uuid IN $0', [...irreparableShowUuids])) {
        historyUuidsToDelete.add(entry.uuid);
      }
    }
    if (irreparableSourceUuids.size > 0) {
      for (const entry of realm
        .objects(PlaybackHistoryEntry)
        .filtered('source.uuid IN $0', [...irreparableSourceUuids])) {
        historyUuidsToDelete.add(entry.uuid);
      }
    }
    if (irreparableTrackUuids.size > 0) {
      for (const entry of realm
        .objects(PlaybackHistoryEntry)
        .filtered('sourceTrack.uuid IN $0', [...irreparableTrackUuids])) {
        historyUuidsToDelete.add(entry.uuid);
      }
    }

    if (historyUuidsToDelete.size > 0) {
      const historyToDelete = realm
        .objects(PlaybackHistoryEntry)
        .filtered('uuid IN $0', [...historyUuidsToDelete]);
      summary.deletedLeafRows += historyToDelete.length;
      // The accounts still have these plays; replaying their feeds restores
      // the ones whose tracks the catalog can supply again.
      replayAccountPlayFeeds(realm, historyToDelete);
      realm.delete(historyToDelete);
    }

    for (const offlineInfo of realm
      .objects(SourceTrackOfflineInfo)
      .filtered('sourceTracks.@count == 0')) {
      offlineInfoUuidsToDelete.add(offlineInfo.sourceTrackUuid);
    }

    if (offlineInfoUuidsToDelete.size > 0) {
      const offlineInfoToDelete = realm
        .objects(SourceTrackOfflineInfo)
        .filtered('sourceTrackUuid IN $0', [...offlineInfoUuidsToDelete]);
      summary.deletedLeafRows += offlineInfoToDelete.length;
      realm.delete(offlineInfoToDelete);
    }

    if (irreparableTrackUuids.size > 0) {
      for (const playerState of realm.objects(PlayerState)) {
        const removedEntryIds = new Set(
          playerState.queueEntries
            .filter((entry) => irreparableTrackUuids.has(entry.sourceTrackUuid))
            .map((entry) => entry.id)
        );

        if (removedEntryIds.size === 0) {
          continue;
        }

        for (let index = playerState.queueEntries.length - 1; index >= 0; index--) {
          if (removedEntryIds.has(playerState.queueEntries[index].id)) {
            playerState.queueEntries.splice(index, 1);
          }
        }
        const order = playerState.shuffleOrder?.entryIds;
        if (order) {
          for (let index = order.length - 1; index >= 0; index--) {
            if (removedEntryIds.has(order[index])) order.splice(index, 1);
          }
        }
        if (playerState.checkpoint && removedEntryIds.has(playerState.checkpoint.entryId)) {
          playerState.checkpoint = null;
        }
        summary.removedQueueEntries += removedEntryIds.size;
      }
    }

    // The version row is the completion flag. Keeping it in this transaction ensures a failed
    // repair is retried on the next launch instead of being mistaken for a successful run.
    realm.create(CatalogStartupRepairState, {
      version: CATALOG_STARTUP_REPAIR_VERSION,
      completedAt: repairDate,
    });
  });

  const durationMs = Date.now() - startedAt;

  if (Object.values(summary).some((count) => count > 0)) {
    try {
      sharedStatsigClient().logEvent(
        catalogStartupRepairEvent(summary, durationMs, CATALOG_STARTUP_REPAIR_VERSION)
      );
    } catch (error) {
      // Repair has already committed. Best-effort telemetry must never block app startup.
      logger.warn('Unable to log catalog startup repair', error);
    }
  }

  logger.info('Catalog startup repair complete', { ...summary, durationMs });
  return summary;
}
