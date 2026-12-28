import { TrackDuration } from '@/relisten/components/track_duration';
import { trackTitle } from '@/relisten/util/track_title';
import { TrackNotes } from '@/relisten/components/source/track_notes';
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
  const { notes } = trackTitle(sourceTrack);
  const stacked = fontScale >= 1.4;
  const controlScale = accessibleControlScale(fontScale);
  const leadingColumnWidth = 28 * Math.max(fontScale, 1);

  const isPlayingThisTrack = currentPlayerTrack?.sourceTrack.uuid === sourceTrack.uuid;
  const showNumber = !isPlayingThisTrack && (showTrackNumber ?? true);
  const PressableView = disabled ? View : TouchableOpacity;

  const inset = !stacked && (showNumber || isPlayingThisTrack) ? leadingColumnWidth : 0;
  const offline = (
    <SourceTrackOfflineIndicator state={offlineIndicatorState(sourceTrack.offlineInfo)} />
  );
  const metadata = (
    <View className="flex-row items-center">
      {offline}
      <View className="ml-2">
        <TrackDuration duration={sourceTrack.humanizedDuration} />
      </View>
    </View>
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
          className={tw(
            'min-w-0 flex-row items-center self-stretch pr-1',
            notes.length ? 'pt-3 pb-1' : 'py-2',
            {
              'flex-1': !stacked,
              'opacity-60': disabled,
            }
          )}
          onPress={() => onPress?.(sourceTrack)}
          onLongPress={onLongPress}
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
            {sourceTrack.title}
          </RelistenText>
          {!stacked && metadata}
        </PressableView>
        {!stacked && actions}
      </View>
      <View style={{ marginLeft: inset }}>
        <TrackNotes notes={notes} />
        {stacked && (
          <View className="flex-row items-center gap-2">
            <RelistenText className="text-gray-400">{sourceTrack.humanizedDuration}</RelistenText>
            {offline}
            <View className="flex-1" />
            {actions}
          </View>
        )}
        {!isLastTrackInSet && <ItemSeparator />}
      </View>
    </View>
  );
};
