import { isHistoryEntryVisible } from '@/relisten/history/visible_history';
import { lastSignedInUserId } from '@/relisten/accounts/visible_account';
import { carplay_logger } from '@/relisten/carplay/carplay_logger';
import { RelistenCarPlayContext } from '@/relisten/carplay/relisten_car_play_context';
import { CarPlayScope } from '@/relisten/carplay/scope';
import { buildTrackSections, isTrackPlayableInScope } from '@/relisten/carplay/track_sections';
import { PlayerQueueTrack } from '@/relisten/player/relisten_player_queue';
import { PlaybackHistoryEntry } from '@/relisten/realm/models/history/playback_history_entry';
import { upsertShowWithSources } from '@/relisten/realm/models/show_repo';
import { Source } from '@/relisten/realm/models/source';
import { SourceTrack } from '@/relisten/realm/models/source_track';

export function queueTracksFromSelection({
  ctx,
  scope,
  orderedTracks,
  selectedTrackUuid,
  sourceUuid,
}: {
  ctx: RelistenCarPlayContext;
  scope: CarPlayScope;
  orderedTracks: SourceTrack[];
  selectedTrackUuid: string;
  sourceUuid?: string;
}) {
  const offlineMode = ctx.userSettings.offlineModeWithDefault();
  const playableTracks = orderedTracks.filter((track) =>
    isTrackPlayableInScope(scope, offlineMode, track)
  );

  const queueTracks = playableTracks.map((track) => PlayerQueueTrack.fromSourceTrack(track));
  const playIndex = playableTracks.findIndex((track) => track.uuid === selectedTrackUuid);

  if (queueTracks.length === 0) {
    carplay_logger.warn('No playable tracks found for source', sourceUuid);
    return false;
  }

  if (playIndex < 0) {
    carplay_logger.warn('Selected track not playable in current scope', selectedTrackUuid);
    return false;
  }

  carplay_logger.info('Replacing queue from CarPlay', {
    queueLength: queueTracks.length,
    playIndex,
    source: sourceUuid,
  });
  ctx.player.queue.replaceQueue(queueTracks, playIndex, { resetShuffle: true });
  ctx.showNowPlaying?.();

  return true;
}

function resolvePlaybackHistorySelection(ctx: RelistenCarPlayContext, entryUuid: string) {
  const entry = ctx.realm.objectForPrimaryKey(PlaybackHistoryEntry, entryUuid);
  if (!entry || !isHistoryEntryVisible(entry, lastSignedInUserId(ctx.realm))) {
    return;
  }

  if (!entry.source || !entry.artist) {
    carplay_logger.warn('History entry missing source or artist', { id: entryUuid });
    return;
  }

  return {
    artist: entry.artist,
    showUuid: entry.show.uuid,
    source: entry.source,
    sourceTrackUuid: entry.sourceTrack.uuid,
  };
}

export async function queuePlaybackHistoryEntry(
  ctx: RelistenCarPlayContext,
  scope: CarPlayScope,
  entryUuid: string
) {
  // Resolve the physical history leaf in a synchronous frame. Only permanent catalog objects and
  // plain identifiers are kept after this point, so clearing history during the request is safe.
  const selection = resolvePlaybackHistorySelection(ctx, entryUuid);
  if (!selection) {
    return;
  }

  const offlineMode = ctx.userSettings.offlineModeWithDefault();
  let { source, artist } = selection;

  if (!source.sourceSets?.length) {
    const response = await ctx.apiClient.showWithSources(selection.showUuid);

    if (response.data) {
      const show = upsertShowWithSources(ctx.realm, response.data);
      source = ctx.realm.objectForPrimaryKey(Source, source.uuid) || source;
      artist = show?.artist || artist;
    }
  }

  const { orderedTracks } = buildTrackSections({
    source,
    artist,
    scope,
    offlineMode,
    currentTrackUuid: ctx.player.queue.currentTrack?.sourceTrack.uuid,
  });

  queueTracksFromSelection({
    ctx,
    scope,
    orderedTracks,
    selectedTrackUuid: selection.sourceTrackUuid,
    sourceUuid: source.uuid,
  });
}
