import { TrackDuration } from '@/relisten/components/track_duration';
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
  const controlScale = accessibleControlScale(fontScale);
  const leadingColumnWidth = 28 * Math.max(fontScale, 1);

  const isPlayingThisTrack = currentPlayerTrack?.sourceTrack.uuid === sourceTrack.uuid;
  const shouldShowTrackNumber = showTrackNumber ?? true;
  const PressableView = disabled ? View : TouchableOpacity;

  return (
    <View
      ref={rowRef}
      className={tw('pl-6 pr-4', { 'opacity-60': disabled, 'bg-relisten-blue-800': highlighted })}
      accessibilityHint={highlighted ? 'Matches your search' : undefined}
    >
      <View className="flex-row items-center">
        <PressableView
          accessibilityRole={accessibilityRole}
          accessibilityState={accessibilityState}
          className="min-w-0 flex-1 flex-row items-center self-stretch"
          onPress={() => onPress?.(sourceTrack)}
          onLongPress={onLongPress}
        >
          {shouldShowTrackNumber && !isPlayingThisTrack && (
            <View className="self-center" style={{ width: leadingColumnWidth }}>
              <RelistenText className="text-lg text-gray-400">
                {sourceTrack.trackPosition}
              </RelistenText>
            </View>
          )}

          {isPlayingThisTrack && (
            <View style={{ width: leadingColumnWidth }}>
              <SoundIndicator
                size={18 * controlScale}
                playing={playbackState === RelistenPlaybackState.Playing}
              />
            </View>
          )}

          <View className="min-w-0 flex-1 flex-row items-center">
            <RelistenText className="shrink py-2 pr-2 text-lg">{sourceTrack.title}</RelistenText>
            <View className="flex-1" />
            <View className="shrink-0 flex-row items-center">
              <SourceTrackOfflineIndicator state={offlineIndicatorState(sourceTrack.offlineInfo)} />
              <View className="ml-2">
                <TrackDuration duration={sourceTrack.humanizedDuration} />
              </View>
            </View>
          </View>
        </PressableView>
        {actions}
      </View>
      {!isLastTrackInSet && (
        <View
          style={
            shouldShowTrackNumber || isPlayingThisTrack ? { marginLeft: leadingColumnWidth } : null
          }
        >
          <ItemSeparator />
        </View>
      )}
    </View>
  );
};
