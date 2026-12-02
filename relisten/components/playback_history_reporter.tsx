import { useRelistenReportTrackEvent } from '@/relisten/player/relisten_player_hooks';
import { useEffect, useState } from 'react';
import { useRelistenApi } from '@/relisten/api/context';
import { PlaybackFlags } from '@/relisten/realm/models/history/playback_history_entry';
import { RelistenPlayerReportTrackEvent } from '@/relisten/player/relisten_player';
import { useUserSettings } from '@/relisten/realm/models/user_settings_repo';
import { TrackListeningHistorySetting } from '@/relisten/realm/models/user_settings';
import { sharedStatsigClient, trackPlaybackEvent } from '@/relisten/events';
import { Platform } from 'react-native';
import { nativePlayer } from '@/modules/relisten-audio-player';
import { useRelistenCastStatus } from '@/relisten/casting/cast_ui';
import { playbackRouteOf } from '@/relisten/history/playback_route';

export function PlaybackHistoryReporterComponent() {
  const { playbackHistoryReporter } = useRelistenApi();
  const reportTrackEvent = useRelistenReportTrackEvent();
  const userSettings = useUserSettings();
  const { isCasting } = useRelistenCastStatus();

  // Used to prevent double reporting when playbackHistoryReporter changes
  const [lastReportedEvent, setLastReportedEvent] = useState<
    RelistenPlayerReportTrackEvent | undefined
  >();

  useEffect(() => {
    if (reportTrackEvent && reportTrackEvent !== lastReportedEvent) {
      setLastReportedEvent(reportTrackEvent);

      sharedStatsigClient().logEvent(
        trackPlaybackEvent(reportTrackEvent.playerQueueTrack.sourceTrack)
      );

      if (userSettings.trackListeningHistoryWithDefault() === TrackListeningHistorySetting.Always) {
        playbackHistoryReporter.recordPlayback({
          playbackFlags:
            reportTrackEvent.playerQueueTrack.sourceTrack.offlineInfo?.isPlayableOffline()
              ? PlaybackFlags.Offline
              : PlaybackFlags.Online,
          playbackStartedAt: reportTrackEvent.playbackStartedAt,
          sourceTrack: reportTrackEvent.playerQueueTrack.sourceTrack,
          playlistContext: reportTrackEvent.playerQueueTrack.playlistContext,
          route: playbackRouteOf(
            isCasting,
            Platform.OS === 'web' ? null : nativePlayer.getAudioOutputRoute()
          ),
        });
      }
    }
  }, [
    playbackHistoryReporter,
    reportTrackEvent,
    lastReportedEvent,
    setLastReportedEvent,
    isCasting,
  ]);

  return <></>;
}
