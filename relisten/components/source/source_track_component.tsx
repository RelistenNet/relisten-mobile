import { TrackDuration } from '@/relisten/components/track_duration';
import { trackTitle } from '@/relisten/util/track_title';
import { AnnotatedTitle, TrackNotesButton } from '@/relisten/components/source/track_notes';
import { RelistenPlaybackState } from '@/modules/relisten-audio-player';
import { ItemSeparator } from '@/relisten/components/item_separator';
import { RelistenText } from '@/relisten/components/relisten_text';
import { SoundIndicator } from '@/relisten/components/sound_indicator';
import {
  offlineIndicatorState,
  SourceTrackOfflineIndicator,
} from '@/relisten/components/source/source_track_offline_indicator';
import { useRelistenPlayerPlaybackState } from '@/relisten/player/relisten_player_hooks';
import { useRelistenPlayerCurrentTrack } from '@/relisten/player/relisten_player_queue_hooks';
import type { PlayShow } from '@/relisten/player/ui/source_track_actions_menu';
import { SourceTrack } from '@/relisten/realm/models/source_track';
import { type ComponentRef, type ReactNode, type Ref } from 'react';
import {
  type AccessibilityRole,
  type AccessibilityState,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { tw } from '@/relisten/util/tw';
import { accessibleControlScale } from '@/relisten/util/accessible_control_scale';

interface SourceTrackProps {
  actions?: ReactNode;
  accessibilityRole?: AccessibilityRole;
  accessibilityState?: AccessibilityState;
  sourceTrack: SourceTrack;
  isLastTrackInSet: boolean;
  onPress?: PlayShow;
  onLongPress?: () => void;
  showTrackNumber?: boolean;
  disabled?: boolean;
  /** Marks a file a search pointed at, without playing it. */
  highlighted?: boolean;
  /** Attached to the row so a screen can scroll it into view. */
  rowRef?: Ref<ComponentRef<typeof View>>;
}

export const SourceTrackComponent = ({
  actions,
  accessibilityRole,
  accessibilityState,
  sourceTrack,
  isLastTrackInSet,
  onPress,
  onLongPress,
  showTrackNumber,
  disabled,
  highlighted = false,
  rowRef,
}: SourceTrackProps) => {
  const currentPlayerTrack = useRelistenPlayerCurrentTrack();
  const playbackState = useRelistenPlayerPlaybackState();
  const { fontScale } = useWindowDimensions();
  const title = trackTitle(sourceTrack);
  const stacked = fontScale >= 1.4;
  const controlScale = accessibleControlScale(fontScale);
  const leadingColumnWidth = 28 * Math.max(fontScale, 1);

  const isPlayingThisTrack = currentPlayerTrack?.sourceTrack.uuid === sourceTrack.uuid;
  const showNumber = !isPlayingThisTrack && (showTrackNumber ?? true);
  const PressableView = disabled ? View : TouchableOpacity;

  const playback = { onPress: () => onPress?.(sourceTrack), onLongPress };
  const offline = (
    <SourceTrackOfflineIndicator state={offlineIndicatorState(sourceTrack.offlineInfo)} />
  );
  const notes = accessibilityRole !== 'checkbox' && (
    <TrackNotesButton title={title} trackUuid={sourceTrack.uuid} />
  );

  return (
    <View
      ref={rowRef}
      className={tw('pl-6 pr-4', { 'bg-relisten-blue-800': highlighted })}
      accessibilityHint={highlighted ? 'Matches your search' : undefined}
    >
      <View className={stacked ? 'py-1' : 'flex-row items-center'}>
        <PressableView
          accessibilityRole={accessibilityRole}
          accessibilityState={accessibilityState}
          className={tw('min-w-0 flex-row items-center self-stretch py-2 pr-1', {
            'flex-1': !stacked,
            'opacity-60': disabled,
          })}
          {...playback}
        >
          {isPlayingThisTrack && (
            <View style={{ width: stacked ? 36 : leadingColumnWidth }}>
              <SoundIndicator
                size={18 * controlScale}
                playing={playbackState === RelistenPlaybackState.Playing}
              />
            </View>
          )}
          {showNumber && !stacked && (
            <View style={{ width: leadingColumnWidth }}>
              <RelistenText className="text-lg text-gray-400">
                {sourceTrack.trackPosition}
              </RelistenText>
            </View>
          )}
          <RelistenText className="min-w-0 flex-1 text-lg">
            {stacked && showNumber && (
              <Text className="text-gray-400">{sourceTrack.trackPosition} </Text>
            )}
            <AnnotatedTitle title={title} />
          </RelistenText>
        </PressableView>
        <View className="flex-row items-center self-stretch">
          {!stacked && notes}
          <PressableView
            accessible={false}
            {...playback}
            className={tw('flex-row items-center self-stretch', stacked ? 'flex-1' : 'shrink-0', {
              'opacity-60': disabled,
            })}
          >
            {!stacked && offline}
            {stacked ? (
              <RelistenText className="text-gray-400">{sourceTrack.humanizedDuration}</RelistenText>
            ) : (
              <View className="ml-2">
                <TrackDuration duration={sourceTrack.humanizedDuration} />
              </View>
            )}
            {stacked && offline}
          </PressableView>
          {stacked && notes}
          {actions}
        </View>
      </View>
      {!isLastTrackInSet && (
        <View
          style={
            !stacked && (showNumber || isPlayingThisTrack)
              ? { marginLeft: leadingColumnWidth }
              : null
          }
        >
          <ItemSeparator />
        </View>
      )}
    </View>
  );
};
