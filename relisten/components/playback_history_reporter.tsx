import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import { useRelistenApi } from '@/relisten/api/context';
import { PlaybackFlags } from '@/relisten/realm/models/history/playback_history_entry';
import { RelistenPlayerReportTrackEvent } from '@/relisten/player/relisten_player';
import { useRelistenPlayer } from '@/relisten/player/relisten_player_hooks';
import { useUserSettings } from '@/relisten/realm/models/user_settings_repo';
import { TrackListeningHistorySetting } from '@/relisten/realm/models/user_settings';
import { sharedStatsigClient, trackPlaybackEvent } from '@/relisten/events';
import { nativePlayer } from '@/modules/relisten-audio-player';
import { useRelistenCastStatus } from '@/relisten/casting/cast_ui';
import { playbackRouteOf } from '@/relisten/history/playback_route';

/**
 * Records each play the player reports. It listens to the player directly
 * rather than through React state, so two plays reported in one render (a
 * short track, then the next) are both recorded.
 */
export function PlaybackHistoryReporterComponent() {
  const player = useRelistenPlayer();
  const { playbackHistoryReporter } = useRelistenApi();
  const userSettings = useUserSettings();
  const { isCasting } = useRelistenCastStatus();

  // The listener reads the latest values without resubscribing on every render.
  const latest = useRef({ playbackHistoryReporter, userSettings, isCasting });
  useEffect(() => {
    latest.current = { playbackHistoryReporter, userSettings, isCasting };
  }, [playbackHistoryReporter, userSettings, isCasting]);

  useEffect(() => {
    const teardown = player.onShouldReportTrack.addListener(
      (event: RelistenPlayerReportTrackEvent) => {
        const { playbackHistoryReporter, userSettings, isCasting } = latest.current;
        const sourceTrack = event.playerQueueTrack.sourceTrack;
        sharedStatsigClient().logEvent(trackPlaybackEvent(sourceTrack));

        if (
          userSettings.trackListeningHistoryWithDefault() !== TrackListeningHistorySetting.Always
        ) {
          return;
        }
        playbackHistoryReporter.recordPlayback({
          playbackFlags: sourceTrack.offlineInfo?.isPlayableOffline()
            ? PlaybackFlags.Offline
            : PlaybackFlags.Online,
          playbackStartedAt: event.playbackStartedAt,
          sourceTrack,
          playlistContext: event.playerQueueTrack.playlistContext,
          route: playbackRouteOf(
            isCasting,
            Platform.OS === 'web' ? null : nativePlayer.getAudioOutputRoute()
          ),
          listening: event.listening,
        });
      }
    );
    return () => {
      teardown();
    };
  }, [player]);

  // The app may be killed in the background; save the listening measured so far.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (next !== 'active') {
        player.checkpointListening();
      }
    });
    return () => subscription.remove();
  }, [player]);

  return <></>;
}
