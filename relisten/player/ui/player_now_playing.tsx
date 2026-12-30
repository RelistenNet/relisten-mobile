import { trackTitle } from '@/relisten/util/track_title';
import colors from 'tailwindcss/colors';
import {
  showVenueName,
  showVenueLocation,
  showVenueLabel,
} from '@/relisten/components/venue_presenters';
import { useShareTrack } from './share_track';
import { RelistenPlaybackState } from '@/modules/relisten-audio-player';
import { RelistenText } from '@/relisten/components/relisten_text';
import { audioAdjustmentNative } from '@/relisten/player/audio_adjustments/audio_adjustment_native';
import { useAudioAdjustmentConfiguration } from '@/relisten/player/audio_adjustments/audio_adjustment_repo';
import {
  useRelistenPlayer,
  useRelistenPlayerPlaybackState,
} from '@/relisten/player/relisten_player_hooks';
import {
  useRelistenPlayerCurrentTrack,
  useRelistenPlayerQueue,
  useRelistenPlayerRepeatState,
  useRelistenPlayerShuffleState,
} from '@/relisten/player/relisten_player_queue_hooks';
import { PlayerRepeatState, PlayerShuffleState } from '@/relisten/player/relisten_player_queue';
import { useIsRemotePlayback } from '@/relisten/player/native_playback_state_hooks';
import { useSonosRepeat } from '@/relisten/sonos/sonos_room_store';
import {
  canCycleRepeat,
  cycleRepeat,
  repeatStateOfSonos,
} from '@/relisten/player/ui/repeat_control';
import { PlayerAudioVisualizer } from '@/relisten/player/ui/player_audio_visualizer';
import {
  CurrentTrackNavigationMenu,
  useShowingTab,
} from '@/relisten/player/ui/current_track_navigation_menu';
import { PlayerActionsMenu } from '@/relisten/player/ui/player_actions_menu';
import { nativeMenuIcons } from '@/relisten/components/menus/native_menu_icons';
import { NativeMenuView } from '@/relisten/components/menus/native_menu_view';
import { shareNowPlayingImage } from '@/relisten/player/share_image/now_playing_share_image';
import {
  playerDisplayDate,
  playerPosterDate,
  playerTrackAccessibilityLabel,
} from '@/relisten/player/ui/player_display_helpers';
import { PlayerOutputRoute } from './player_output_route';
import { ScrubberRow } from '@/relisten/player/ui/player_scrubber';
import { RelistenBlue } from '@/relisten/relisten_blue';
import { tw } from '@/relisten/util/tw';
import { Ionicons, MaterialCommunityIcons, MaterialIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { type ReactNode, type Ref, useState } from 'react';
import {
  Platform,
  TouchableOpacity,
  useWindowDimensions,
  View,
  type ViewInstance,
} from 'react-native';
import { PlayOnButton } from '@/relisten/player/ui/play_on_button';
import * as Progress from 'react-native-progress';

function ShowIdentity({ visualizerActive, width }: { visualizerActive: boolean; width: number }) {
  const currentTrack = useRelistenPlayerCurrentTrack()?.sourceTrack;

  if (!currentTrack) {
    return null;
  }

  const show = currentTrack.show;
  const venueName = showVenueName(show);
  const location = showVenueLocation(show);
  const { day, month, year } = playerPosterDate(show.displayDate);
  const posterScale = Math.min(Math.max(width / 402, 0.82), 1.12);

  return (
    <View
      accessible
      accessibilityLabel={[currentTrack.artist.name, show.displayDate, venueName, location]
        .filter(Boolean)
        .join(', ')}
      className="w-full items-center"
    >
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        className="w-full items-center"
      >
        <View className="w-full flex-row items-center gap-4 px-7">
          <View className="h-px flex-1 bg-relisten-blue-700/60" />
          <RelistenText
            adjustsFontSizeToFit
            allowFontScaling={false}
            className="min-w-0 shrink font-semibold uppercase text-relisten-blue-200/75"
            minimumFontScale={0.6}
            numberOfLines={1}
            style={{ fontSize: 13 * posterScale, letterSpacing: 5 * posterScale }}
          >
            {currentTrack.artist.name}
          </RelistenText>
          <View className="h-px flex-1 bg-relisten-blue-700/60" />
        </View>

        <View className="flex-row items-center justify-center gap-5">
          <RelistenText
            allowFontScaling={false}
            className="font-semibold text-relisten-blue-200/75"
            style={{ fontSize: 22 * posterScale, letterSpacing: 3 * posterScale }}
          >
            {month}
          </RelistenText>
          <View className="h-12 w-px bg-relisten-blue-600/70" />
          <RelistenText
            allowFontScaling={false}
            className="font-light leading-none text-relisten-blue-100/80"
            style={{ fontSize: 72 * posterScale }}
          >
            {day}
          </RelistenText>
          <View className="h-12 w-px bg-relisten-blue-600/70" />
          <RelistenText
            allowFontScaling={false}
            className="font-semibold text-relisten-blue-200/75"
            style={{ fontSize: 22 * posterScale, letterSpacing: 2 * posterScale }}
          >
            {year}
          </RelistenText>
        </View>

        {venueName && (
          <View className="mt-0.5 w-full items-center">
            <View className="w-full flex-row items-center gap-4 px-7">
              <View className="h-px min-w-[16px] flex-1 bg-relisten-blue-700/60" />
              <RelistenText
                allowFontScaling={false}
                className="shrink text-center font-light uppercase text-relisten-blue-200"
                numberOfLines={2}
                style={{
                  fontSize: 14 * posterScale,
                  letterSpacing: 3 * posterScale,
                  lineHeight: 22 * posterScale,
                  maxWidth: '78%',
                }}
              >
                {venueName}
              </RelistenText>
              <View className="h-px min-w-[16px] flex-1 bg-relisten-blue-700/60" />
            </View>
            <RelistenText
              adjustsFontSizeToFit
              allowFontScaling={false}
              className="mt-1 w-full px-7 text-center uppercase text-relisten-blue-300/65"
              minimumFontScale={0.6}
              numberOfLines={1}
              style={{
                fontSize: 12 * posterScale,
                letterSpacing: 3 * posterScale,
              }}
            >
              {location}
            </RelistenText>
          </View>
        )}
        {Platform.OS === 'ios' && (
          <View className="mb-1 mt-4 w-full px-5">
            <PlayerAudioVisualizer active={visualizerActive} />
          </View>
        )}
      </View>
    </View>
  );
}

const previewStyle = { fontSize: 12.5 };

function TrackNotesPreview({ text }: { text: string }) {
  const [overflow, setOverflow] = useState(false);

  return (
    <View className="pb-3">
      {/* iOS only reports visible lines. Measure a second line at the full row width. */}
      <RelistenText
        accessible={false}
        importantForAccessibility="no-hide-descendants"
        pointerEvents="none"
        className="absolute inset-x-0 top-0 opacity-0"
        style={previewStyle}
        numberOfLines={2}
        onTextLayout={({ nativeEvent }) => setOverflow(nativeEvent.lines.length > 1)}
      >
        {text}
      </RelistenText>
      <View className="justify-center">
        <RelistenText
          className={overflow ? 'mr-6 text-gray-400' : 'text-gray-400'}
          style={previewStyle}
          numberOfLines={1}
        >
          {text}
        </RelistenText>
        {overflow && (
          <MaterialIcons
            name="chevron-right"
            size={18}
            color={colors.gray[400]}
            style={{ position: 'absolute', right: 0 }}
          />
        )}
      </View>
    </View>
  );
}

function CurrentTrackInfo({ headingRef }: { headingRef?: Ref<ViewInstance> }) {
  const currentPlayerTrack = useRelistenPlayerCurrentTrack();
  const { fontScale } = useWindowDimensions();
  const isAccessibilityLayout = fontScale >= 1.4;

  const shareTrack = useShareTrack();
  const tab = useShowingTab();
  const track = currentPlayerTrack?.sourceTrack;
  const artist = track?.artist;
  const show = track?.show;

  if (!track || !artist || !show) {
    return null;
  }

  const venueLabel = showVenueLabel(show, ' · ');
  const title = trackTitle(track);
  const accessibilityLabel = [
    'Now Playing',
    title.clean,
    artist.name,
    playerDisplayDate(show.displayDate),
    venueLabel,
  ]
    .filter(Boolean)
    .join(', ');

  // Shift the spare space above the title and icons. Their 44pt targets
  // still end before the note starts.
  const hasInlineNotes = !isAccessibilityLayout && title.notes.length > 0;
  const alignWithTitle = hasInlineNotes && 'pt-4';

  const shareButton = (
    <View className="h-11 w-11">
      <NativeMenuView
        actions={[
          { id: 'share-link', image: nativeMenuIcons.shareLink, title: 'Share Link' },
          {
            id: 'share-image-timestamp',
            image: nativeMenuIcons.shareImage,
            title: 'Share as Image with Timestamp',
          },
          { id: 'share-image', image: nativeMenuIcons.shareImage, title: 'Share as Image' },
        ]}
        onPressAction={({ nativeEvent }) => {
          if (nativeEvent.event === 'share-image-timestamp') {
            shareNowPlayingImage({ timestamp: true });
          } else if (nativeEvent.event === 'share-image') {
            shareNowPlayingImage({ timestamp: false });
          } else {
            void shareTrack(track);
          }
        }}
      >
        {/* The iOS menu host offsets its child 8pt left. */}
        <View
          accessible
          accessibilityLabel={`Share ${playerTrackAccessibilityLabel(track)}`}
          accessibilityRole="button"
          className={tw('h-11 w-11 translate-x-2 items-center justify-center', alignWithTitle)}
          collapsable={false}
        >
          <MaterialIcons
            color="white"
            name={Platform.OS === 'ios' ? 'ios-share' : 'share'}
            size={21}
          />
        </View>
      </NativeMenuView>
    </View>
  );

  const actionButtons = (
    <View className="flex-row items-center gap-2">
      {shareButton}
      <View className="h-11 w-11">
        <PlayerActionsMenu>
          {/* The iOS menu host offsets its child 8pt left. */}
          <View
            accessible
            accessibilityLabel={`Actions for ${playerTrackAccessibilityLabel(track)}`}
            accessibilityRole="button"
            className={tw('h-11 w-11 translate-x-2 items-center justify-center', alignWithTitle)}
            collapsable={false}
          >
            <Ionicons color="white" name="ellipsis-horizontal" size={22} />
          </View>
        </PlayerActionsMenu>
      </View>
    </View>
  );

  return (
    <View className={tw('px-5', hasInlineNotes && '-mt-2')}>
      <TouchableOpacity
        ref={headingRef}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityHint="Opens track details and actions"
        onPress={() => router.push({ pathname: '/relisten/track-details', params: { tab } })}
      >
        <View
          className={tw(
            'min-w-0',
            !isAccessibilityLayout && 'min-h-[44px] justify-center pr-28',
            alignWithTitle
          )}
        >
          <RelistenText
            className="text-2xl font-bold leading-tight"
            numberOfLines={!isAccessibilityLayout && !title.notes.length ? 2 : undefined}
          >
            {track.title}
          </RelistenText>
        </View>
        {title.notes.length > 0 && <TrackNotesPreview text={title.notes.join('\n')} />}
      </TouchableOpacity>
      <CurrentTrackNavigationMenu>
        <View>
          <RelistenText
            className={title.notes.length ? 'text-lg' : 'mt-1 text-lg'}
            numberOfLines={isAccessibilityLayout ? undefined : 1}
          >
            {artist.name}
            {isAccessibilityLayout ? ` · ${playerDisplayDate(show.displayDate)}` : ''}
          </RelistenText>
          {venueLabel ? (
            <RelistenText
              className="mt-0.5 text-base text-gray-400"
              numberOfLines={isAccessibilityLayout ? undefined : 1}
            >
              {venueLabel}
            </RelistenText>
          ) : null}
        </View>
      </CurrentTrackNavigationMenu>
      <View className={isAccessibilityLayout ? 'mt-2' : 'absolute right-5 top-0'}>
        {actionButtons}
      </View>
    </View>
  );
}

/** Shared transport for the expanded player and its compact scrolling header. */
export function PlayerControls({ compact = false }: { compact?: boolean }) {
  const player = useRelistenPlayer();
  const playbackState = useRelistenPlayerPlaybackState();
  const track = useRelistenPlayerCurrentTrack()?.sourceTrack;

  let playbackStateIcon = (
    <MaterialIcons color="white" name="play-arrow" size={compact ? 28 : 46} />
  );
  let playbackLabel = 'Play';

  if (playbackState === RelistenPlaybackState.Playing) {
    playbackStateIcon = <MaterialIcons color="white" name="pause" size={compact ? 28 : 46} />;
    playbackLabel = 'Pause';
  } else if (playbackState === RelistenPlaybackState.Stalled) {
    playbackStateIcon = (
      <Progress.CircleSnail color="white" indeterminate size={compact ? 24 : 34} />
    );
    playbackLabel = 'Buffering';
  }

  return (
    <View
      className={
        compact ? 'flex-row items-center gap-2' : 'flex-row items-center justify-between px-12'
      }
    >
      <TouchableOpacity
        accessibilityLabel="Previous track"
        accessibilityRole="button"
        className="min-h-[44px] min-w-[44px] items-center justify-center"
        onPress={() => {
          player.back();
          void Haptics.selectionAsync();
        }}
      >
        <MaterialCommunityIcons color="white" name="skip-backward" size={compact ? 24 : 34} />
      </TouchableOpacity>
      <TouchableOpacity
        accessibilityLabel={
          track ? `${playbackLabel} ${playerTrackAccessibilityLabel(track)}` : playbackLabel
        }
        accessibilityRole="button"
        className={tw(
          'items-center justify-center rounded-full border border-white/30 bg-white/5',
          compact ? 'h-11 w-11' : 'h-16 w-16'
        )}
        onPress={() => player.togglePauseResume()}
      >
        {playbackStateIcon}
      </TouchableOpacity>
      <TouchableOpacity
        accessibilityLabel="Next track"
        accessibilityRole="button"
        accessibilityState={{ disabled: player.queue.isCurrentTrackLast }}
        className={tw(
          'min-h-[44px] min-w-[44px] items-center justify-center',
          player.queue.isCurrentTrackLast && 'opacity-40'
        )}
        disabled={player.queue.isCurrentTrackLast}
        onPress={() => {
          player.next();
          void Haptics.selectionAsync();
        }}
      >
        <MaterialCommunityIcons color="white" name="skip-forward" size={compact ? 24 : 34} />
      </TouchableOpacity>
    </View>
  );
}

function PlayerSecondaryControls({ historyButton }: { historyButton?: ReactNode }) {
  const queue = useRelistenPlayerQueue();
  // On Sonos, shuffle reorders the phone's queue, which is saved to the room;
  // repeat is the room's own setting (see `cycleRepeat`).
  const roomRepeat = useSonosRepeat();
  const [shuffleState] = useRelistenPlayerShuffleState();
  const [phoneRepeatState] = useRelistenPlayerRepeatState();
  const audioEqualizerConfiguration = useAudioAdjustmentConfiguration();

  const repeatState = roomRepeat ? repeatStateOfSonos(roomRepeat.repeatMode) : phoneRepeatState;
  const repeatDisabled = !canCycleRepeat(roomRepeat);
  const isShuffleOn = shuffleState === PlayerShuffleState.SHUFFLE_ON;
  const isRepeatTrack = repeatState === PlayerRepeatState.REPEAT_TRACK;
  const isRepeatQueue = repeatState === PlayerRepeatState.REPEAT_QUEUE;
  const isRepeatOn = isRepeatTrack || isRepeatQueue;
  const isAudioEqualizerOn = audioEqualizerConfiguration?.enabled ?? false;
  const supportsAudioEqualizer = audioAdjustmentNative.capabilities().supported;
  const inactiveColor = 'rgba(255, 255, 255, 0.62)';

  const toggleShuffle = () => {
    queue.setShuffleState(
      isShuffleOn ? PlayerShuffleState.SHUFFLE_OFF : PlayerShuffleState.SHUFFLE_ON
    );
    void Haptics.selectionAsync();
  };

  const toggleRepeat = () => {
    if (cycleRepeat(queue)) {
      void Haptics.selectionAsync();
    }
  };

  return (
    <View className="flex-row items-center justify-between px-4">
      <TouchableOpacity
        accessibilityLabel={isShuffleOn ? 'Turn shuffle off' : 'Turn shuffle on'}
        accessibilityRole="button"
        accessibilityState={{ selected: isShuffleOn }}
        className="h-11 w-11 items-center justify-center"
        onPress={toggleShuffle}
      >
        <MaterialCommunityIcons
          color={isShuffleOn ? RelistenBlue['300'] : inactiveColor}
          name="shuffle"
          size={20}
        />
      </TouchableOpacity>
      <TouchableOpacity
        accessibilityLabel="Repeat"
        accessibilityValue={{
          text: isRepeatTrack ? 'One track' : isRepeatQueue ? 'All tracks' : 'Off',
        }}
        accessibilityHint="Cycles through all tracks, one track, and off."
        accessibilityRole="button"
        accessibilityState={{ selected: isRepeatOn, disabled: repeatDisabled }}
        className={tw('h-11 w-11 items-center justify-center', repeatDisabled && 'opacity-40')}
        disabled={repeatDisabled}
        onPress={toggleRepeat}
      >
        <MaterialCommunityIcons
          color={isRepeatOn ? RelistenBlue['300'] : inactiveColor}
          name={isRepeatTrack ? 'repeat-once' : 'repeat'}
          size={20}
        />
      </TouchableOpacity>
      {supportsAudioEqualizer && (
        <TouchableOpacity
          accessibilityLabel="Open Audio Equalizer"
          accessibilityRole="button"
          accessibilityState={{ selected: isAudioEqualizerOn }}
          className="h-11 w-11 items-center justify-center"
          onPress={() => router.push('/relisten/audio-adjustments')}
        >
          <MaterialCommunityIcons
            color={isAudioEqualizerOn ? RelistenBlue['300'] : inactiveColor}
            name="equalizer"
            size={20}
          />
        </TouchableOpacity>
      )}
      {historyButton}
      <PlayOnButton activeColor={RelistenBlue['300']} inactiveColor={inactiveColor} />
    </View>
  );
}

type PlayerNowPlayingProps = {
  headingRef?: Ref<ViewInstance>;
  onOpenHistory?: () => void;
  visualizerActive?: boolean;
  onScrubbingChange?: (scrubbing: boolean) => void;
  /** The width the player is drawn in; the side rail is narrower than its window. */
  width?: number;
};

export function PlayerNowPlaying({
  headingRef,
  onOpenHistory,
  visualizerActive = true,
  onScrubbingChange,
  width,
}: PlayerNowPlayingProps) {
  const currentTrack = useRelistenPlayerCurrentTrack();
  const remote = useIsRemotePlayback();
  const { fontScale, width: windowWidth } = useWindowDimensions();
  const showDecorativeIdentity = fontScale < 1.4;

  if (!currentTrack) {
    return (
      <View className="flex-1 items-center justify-center px-6">
        <RelistenText className="text-center text-xl font-semibold">
          Nothing is playing
        </RelistenText>
      </View>
    );
  }

  return (
    <View className={tw('pb-4', showDecorativeIdentity ? 'pt-4' : 'pt-7')}>
      {showDecorativeIdentity && (
        <ShowIdentity visualizerActive={visualizerActive && !remote} width={width ?? windowWidth} />
      )}
      <View className={showDecorativeIdentity ? 'mt-3' : undefined}>
        <CurrentTrackInfo headingRef={headingRef} />
      </View>
      <View className="mt-4 px-5">
        <ScrubberRow subduedCache onScrubbingChange={onScrubbingChange} />
      </View>
      <View className="mt-1">
        <PlayerControls />
      </View>
      <View className="mt-3 pb-1 pt-1">
        <PlayerSecondaryControls
          historyButton={
            onOpenHistory ? (
              <TouchableOpacity
                accessibilityLabel="Listening history"
                accessibilityRole="button"
                className="h-11 w-11 items-center justify-center"
                onPress={onOpenHistory}
              >
                <MaterialIcons name="history" size={20} color="rgba(255,255,255,0.62)" />
              </TouchableOpacity>
            ) : undefined
          }
        />
        <PlayerOutputRoute cn="mt-1 px-6 text-center text-sm text-relisten-blue-200" />
      </View>
    </View>
  );
}
