import { showVenueName } from '@/relisten/components/venue_presenters';
import { rangeLabel } from '@/relisten/playlists/playlist_ranges';
import { TrackDuration } from '@/relisten/components/track_duration';
import { RelistenPlaybackState } from '@/modules/relisten-audio-player';
import { RelistenText } from '@/relisten/components/relisten_text';
import {
  offlineIndicatorState,
  SourceTrackOfflineIndicator,
} from '@/relisten/components/source/source_track_offline_indicator';
import {
  useRelistenPlayer,
  useRelistenPlayerPlaybackState,
} from '@/relisten/player/relisten_player_hooks';
import { type PlayerQueueTrack } from '@/relisten/player/relisten_player_queue';
import { MaterialIcons } from '@expo/vector-icons';
import { StyleSheet, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { playerTrackAccessibilityLabel, playerQueueDate } from './player_display_helpers';
import { PlayerQueueActionsMenu } from './player_queue_actions_menu';
import type { LinkPosition } from '@/relisten/playlists/playlist_drag_slots';
import { LinkCardRow } from '@/relisten/playlists/ui/link_card';
import { QueueDragHandle } from './player_queue_row';

function CurrentTrackPlaybackButton() {
  const player = useRelistenPlayer();
  const state = useRelistenPlayerPlaybackState();
  const playing = state === RelistenPlaybackState.Playing;
  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={playing ? 'Pause current track' : 'Resume current track'}
      className="h-11 w-11 items-center justify-center"
      onPress={() => player.togglePauseResume()}
    >
      <MaterialIcons
        name={playing ? 'pause-circle-filled' : 'play-circle-filled'}
        size={32}
        color="white"
      />
    </TouchableOpacity>
  );
}

export function PlayerQueueTrayRow({
  track,
  index,
  current,
  showArtist,
  link,
  linkPlaying,
  drag,
}: {
  track: PlayerQueueTrack;
  index: number;
  current: boolean;
  showArtist: boolean;
  /** Where this track sits in a run of linked tracks, which shuffle keeps together. */
  link?: LinkPosition;
  linkPlaying: boolean;
  drag: () => void;
}) {
  const player = useRelistenPlayer();
  const source = track.sourceTrack;
  const range = rangeLabel(track.playlistContext ?? {}, source.duration ?? undefined);
  const { fontScale } = useWindowDimensions();
  const stackControls = fontScale >= 1.4;
  return (
    <LinkCardRow
      link={link}
      playing={linkPlaying}
      paddingLeft={16}
      paddingRight={8}
      style={stackControls ? undefined : styles.inline}
    >
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={[playerTrackAccessibilityLabel(source), range, track.durationLabel]
          .filter(Boolean)
          .join(', ')}
        accessibilityState={{ selected: current }}
        accessibilityHint={
          current ? 'Pauses or resumes the current track.' : 'Plays this queued track.'
        }
        className={
          stackControls
            ? 'min-h-[44px] justify-center py-2'
            : 'min-h-[44px] min-w-0 flex-1 justify-center py-2'
        }
        onPress={() => (current ? player.togglePauseResume() : player.playTrackAtIndex(index))}
      >
        <RelistenText
          className={
            current
              ? 'min-w-0 text-base font-semibold text-relisten-blue-200'
              : 'min-w-0 text-base font-semibold'
          }
          numberOfLines={stackControls ? undefined : 2}
        >
          {source.title}
        </RelistenText>
        <RelistenText
          className="mt-[3px] text-sm text-gray-300/70"
          numberOfLines={stackControls ? undefined : 1}
        >
          {[playerQueueDate(source.show.displayDate), showVenueName(source.show)]
            .filter(Boolean)
            .join(' · ')}
        </RelistenText>
        {showArtist && (
          <RelistenText
            className="mt-[3px] text-sm text-gray-300/70"
            numberOfLines={stackControls ? undefined : 1}
          >
            {source.artist.name}
          </RelistenText>
        )}
        {range && (
          <RelistenText numberOfLines={1} className="mt-0.5 text-sm text-gray-300/70 tabular-nums">
            Clip {range}
          </RelistenText>
        )}
      </TouchableOpacity>
      <View
        className={
          stackControls ? 'mt-1 flex-row items-center justify-end' : 'flex-row items-center'
        }
      >
        {current && <CurrentTrackPlaybackButton />}
        {/* Centered in the row beside the duration, as on show and playlist rows. */}
        <SourceTrackOfflineIndicator state={offlineIndicatorState(source.offlineInfo)} />
        <View className="ml-2 h-11 justify-center">
          <TrackDuration duration={track.durationLabel} />
        </View>
        <View className="ml-3 flex-row items-center">
          <PlayerQueueActionsMenu index={index} queueTrack={track} iconAlignment="center" />
          <QueueDragHandle drag={drag} label={playerTrackAccessibilityLabel(source)} />
        </View>
      </View>
    </LinkCardRow>
  );
}

const styles = StyleSheet.create({
  inline: { flexDirection: 'row', alignItems: 'center' },
});
