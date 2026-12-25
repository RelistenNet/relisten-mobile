import { cleanTrackTitle } from '@/relisten/util/track_title';
import { RelistenPlaybackState } from '@/modules/relisten-audio-player';
import { useIsWideLayout } from '@/relisten/util/wide_layout';
import { setPlayerRailOpen } from './player_rail_state';
import Flex from '@/relisten/components/flex';
import { RelistenText } from '@/relisten/components/relisten_text';
import {
  useRelistenPlayer,
  useRelistenPlayerPlaybackState,
} from '@/relisten/player/relisten_player_hooks';
import { useRelistenPlayerCurrentTrack } from '@/relisten/player/relisten_player_queue_hooks';
import { useNativePlaybackProgress } from '@/relisten/player/native_playback_state_hooks';
import {
  playerPresentationProgress,
  playerPresentationContentReady,
  usePlayerPresentation,
} from '@/relisten/player/ui/player_presentation';
import { MaterialIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { BlurView } from 'expo-blur';
import { useCallback, useEffect, useState } from 'react';
import {
  AccessibilityInfo,
  LayoutChangeEvent,
  Platform,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { ScrubberRow } from './player_scrubber';
import { playerQueueDate, playerTrackAccessibilityLabel } from './player_display_helpers';
import * as Progress from 'react-native-progress';
import { PlayOnButton } from '@/relisten/player/ui/play_on_button';
import { playerOutputLabel, usePlayerOutput } from '@/relisten/player/ui/player_output_route';
import { RelistenBlue } from '@/relisten/relisten_blue';
import { useShouldMakeNetworkRequests } from '@/relisten/util/netinfo';
import {
  useIsPlayerBottomBarVisible,
  PlayerBarPlacementBackend,
  usePlayerBarPlacementOffset,
  useRelistenPlayerBottomBarContext,
} from './player_bar_layout';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Extrapolation,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';

const EXPANSION_ACTIVATION_DISTANCE = 2;
const EXPANSION_PROJECTION_SECONDS = 0.18;
const TAP_EQUIVALENT_DISTANCE = 8;

function OfflineBanner() {
  return (
    <View className="flex flex-row items-center justify-center px-3 py-2 pb-0">
      <View className="mr-1">
        <MaterialIcons name="cloud-off" size={20} color="white" />
      </View>
      <RelistenText className="text-sm text-white">
        Offline. You can stream downloaded tracks
      </RelistenText>
    </View>
  );
}

interface PlayerBottomBarContentsProps {
  placementBackend: PlayerBarPlacementBackend;
}

function NativeTabsAccessoryProgress() {
  const progress = useNativePlaybackProgress();
  const percent =
    progress?.duration && progress.duration > 0
      ? Math.max(0, Math.min(1, progress.elapsed / progress.duration))
      : 0;

  return (
    <View
      pointerEvents="none"
      className="absolute bottom-px left-5 right-5 h-[2px] overflow-hidden rounded-full bg-slate-400/20"
    >
      <View className="h-full rounded-full bg-cyan-400" style={{ width: `${percent * 100}%` }} />
    </View>
  );
}

function PlayerBottomBarProgress({
  placementBackend,
}: {
  placementBackend: PlayerBarPlacementBackend;
}) {
  return placementBackend === 'nativeTabsAccessory' ? (
    <NativeTabsAccessoryProgress />
  ) : (
    <View className="mx-0.5 overflow-hidden rounded-full bg-slate-400/10 px-1.5 py-0.5">
      <ScrubberRow showTimes={false} />
    </View>
  );
}

function SonosJoinButton({ label }: { label: string }) {
  const router = useRouter();
  return (
    <TouchableOpacity
      accessibilityRole="button"
      className="min-h-[44px] grow flex-row items-center gap-3 px-2"
      onPress={() => router.push('/relisten/play-on')}
    >
      <MaterialIcons name="speaker" size={25} color={RelistenBlue[200]} />
      <View className="min-w-0 flex-1">
        <RelistenText numberOfLines={1} className="font-semibold">
          Join Sonos Playback
        </RelistenText>
        <RelistenText numberOfLines={1} className="text-sm text-slate-200">
          {label}
        </RelistenText>
      </View>
      <MaterialIcons name="chevron-right" size={22} color={RelistenBlue[200]} />
    </TouchableOpacity>
  );
}

function PlayerBottomBarContents({ placementBackend }: PlayerBottomBarContentsProps) {
  'use no memo';

  const currentTrack = useRelistenPlayerCurrentTrack();
  const playbackState = useRelistenPlayerPlaybackState();
  const player = useRelistenPlayer();
  const output = usePlayerOutput();
  const { height } = useWindowDimensions();
  const {
    beginInteractivePresentation,
    closePlayer,
    openPlayer: openFullScreenPlayer,
  } = usePlayerPresentation();
  const isWide = useIsWideLayout();
  // A wide window has no full-screen player: the mini bar shows only while the
  // rail is hidden, and opening the player brings the rail back.
  const openPlayer = isWide ? () => setPlayerRailOpen(true) : openFullScreenPlayer;
  const gesturePresentationStarted = useSharedValue(false);
  const gestureStartProgress = useSharedValue(0);
  const gestureDistance = Math.max(height * 0.72, 1);

  if (!currentTrack) {
    return <></>;
  }

  const track = currentTrack.sourceTrack;
  const isAccessory = placementBackend === 'nativeTabsAccessory';
  // The fixed-height native accessory must fit controls and two metadata lines.
  // Keep its text at the designed size; the expanded player supports Dynamic Type.
  const metadataFontSizeLimit = isAccessory ? 1 : undefined;
  const playbackIconSize = isAccessory ? 26 : 30;
  // UIKit owns the accessory height. Keep progress inside that frame instead of
  // adding its height below the native route control.
  const rootContainerCn = isAccessory ? 'h-full justify-center' : 'flex-1';
  const headerRowCn = isAccessory ? 'min-h-[38px] items-center' : 'items-center mb-1.5';
  const titleClassName = isAccessory
    ? 'text-[15px] font-semibold text-white'
    : 'text-base font-semibold text-white';
  const subtitleClassName = isAccessory ? 'text-xs text-slate-200' : 'text-sm text-slate-200';
  const transportButtonClassName = isAccessory
    ? 'h-11 w-11 items-center justify-center rounded-full bg-white/15'
    : 'h-10 w-10 items-center justify-center rounded-full bg-white/10';

  let playbackLabel = 'Play';
  let playbackStateIcon = <MaterialIcons name="play-arrow" size={playbackIconSize} color="white" />;

  if (playbackState == RelistenPlaybackState.Playing) {
    playbackLabel = 'Pause';
    playbackStateIcon = <MaterialIcons name="pause" size={playbackIconSize} color="white" />;
  } else if (playbackState == RelistenPlaybackState.Stalled) {
    playbackLabel = 'Buffering';
    playbackStateIcon = (
      <Progress.CircleSnail indeterminate={true} size={isAccessory ? 22 : 28} color="white" />
    );
  }

  const expandGesture = Gesture.Pan()
    .enabled(!isWide)
    .activeOffsetY(-EXPANSION_ACTIVATION_DISTANCE)
    .failOffsetX([-24, 24])
    .failOffsetY(EXPANSION_ACTIVATION_DISTANCE)
    .onBegin(() => {
      gesturePresentationStarted.value = false;
    })
    .onStart(() => {
      gesturePresentationStarted.value = true;
      gestureStartProgress.value = playerPresentationProgress.value;
      runOnJS(beginInteractivePresentation)();
    })
    .onUpdate((event) => {
      playerPresentationProgress.value = Math.max(
        0,
        Math.min(1, gestureStartProgress.value - event.translationY / gestureDistance)
      );
    })
    .onEnd((event) => {
      if (Math.abs(event.translationY) <= TAP_EQUIVALENT_DISTANCE) {
        runOnJS(openPlayer)();
        return;
      }

      const projectedProgress =
        playerPresentationProgress.value -
        (event.velocityY * EXPANSION_PROJECTION_SECONDS) / gestureDistance;

      if (projectedProgress > 0.32) {
        runOnJS(openPlayer)();
      } else {
        runOnJS(closePlayer)();
      }
    })
    .onFinalize((_event, success) => {
      if (success || !gesturePresentationStarted.value) return;

      if (playerPresentationProgress.value > 0.32) {
        runOnJS(openPlayer)();
      } else {
        runOnJS(closePlayer)();
      }
    });
  const openGesture = Gesture.Tap().onEnd((_event, success) => {
    if (success) runOnJS(openPlayer)();
  });
  const metadataGesture = Gesture.Exclusive(expandGesture, openGesture);

  return (
    <Flex column cn={rootContainerCn}>
      <Flex cn={headerRowCn}>
        <TouchableOpacity
          accessibilityLabel={`${playbackLabel} ${playerTrackAccessibilityLabel(track)}`}
          accessibilityRole="button"
          className={transportButtonClassName}
          onPress={() => {
            player.togglePauseResume();
          }}
        >
          {playbackStateIcon}
        </TouchableOpacity>
        <GestureDetector gesture={metadataGesture}>
          <Animated.View
            accessible
            accessibilityLabel={`Open player for ${playerTrackAccessibilityLabel(track)}`}
            accessibilityRole="button"
            className={`${isAccessory ? 'ml-2' : 'ml-3'} min-w-0 flex-1`}
            onAccessibilityTap={openPlayer}
          >
            <Flex column cn="min-w-0">
              <RelistenText
                className={titleClassName}
                maxFontSizeMultiplier={metadataFontSizeLimit}
                numberOfLines={1}
              >
                {cleanTrackTitle(track)}
              </RelistenText>
              {output?.connecting ? (
                // Taps don't reach the room until it takes the queue, so say where it's going.
                <RelistenText
                  className={subtitleClassName}
                  maxFontSizeMultiplier={metadataFontSizeLimit}
                  numberOfLines={1}
                >
                  {playerOutputLabel(output)}
                </RelistenText>
              ) : (
                /* Reserve space for the date even when the artist name is long. */
                <View className="min-w-0 flex-row items-baseline">
                  <RelistenText
                    className={`${subtitleClassName} min-w-0 shrink`}
                    maxFontSizeMultiplier={metadataFontSizeLimit}
                    numberOfLines={1}
                  >
                    {track.artist.name}
                  </RelistenText>
                  <RelistenText
                    className={`${subtitleClassName} shrink-0`}
                    maxFontSizeMultiplier={metadataFontSizeLimit}
                    numberOfLines={1}
                  >
                    {', '}
                    {playerQueueDate(track.show.displayDate)}
                  </RelistenText>
                </View>
              )}
            </Flex>
          </Animated.View>
        </GestureDetector>
        <Flex cn={isAccessory ? 'ml-2 items-center self-center' : 'ml-2 items-center'}>
          <PlayOnButton
            activeColor={RelistenBlue['200']}
            inactiveColor="rgba(226, 232, 240, 0.78)"
          />
        </Flex>
      </Flex>
      <PlayerBottomBarProgress placementBackend={placementBackend} />
    </Flex>
  );
}

interface PlayerBottomBarProps {
  placementBackend?: PlayerBarPlacementBackend;
}

const OFFLINE_OVERLAY_MIN_HEIGHT = 104;
const OFFLINE_ACCESSORY_MIN_HEIGHT = 96;
// With Reduce Transparency on, Liquid Glass (tab bar, native accessory) renders as an
// opaque fill. BlurView's material falls back to a different grey, so match glass instead.
const REDUCED_TRANSPARENCY_GLASS_COLOR = '#101617';

function useIsReduceTransparencyEnabled() {
  const [isEnabled, setIsEnabled] = useState(false);

  useEffect(() => {
    let isMounted = true;
    void AccessibilityInfo.isReduceTransparencyEnabled().then((enabled) => {
      if (isMounted) setIsEnabled(enabled);
    });
    const subscription = AccessibilityInfo.addEventListener(
      'reduceTransparencyChanged',
      setIsEnabled
    );

    return () => {
      isMounted = false;
      subscription.remove();
    };
  }, []);

  return isEnabled;
}

export function PlayerBottomBar({ placementBackend = 'overlay' }: PlayerBottomBarProps) {
  'use no memo';

  const isOnline = useShouldMakeNetworkRequests();
  const isReduceTransparencyEnabled = useIsReduceTransparencyEnabled();
  // expo-blur only tints on Android unless the content behind is wrapped as a
  // blur target, so the rows under the bar showed through. Android draws an
  // opaque surface in the tab bar's color instead.
  const opaqueSurfaceColor =
    Platform.OS === 'android'
      ? RelistenBlue['950']
      : isReduceTransparencyEnabled
        ? REDUCED_TRANSPARENCY_GLASS_COLOR
        : undefined;
  const { playerBottomBarHeight, setPlayerBottomBarHeight, sonosJoinLabel } =
    useRelistenPlayerBottomBarContext();
  const placementOffset = usePlayerBarPlacementOffset();
  const { isPresentationActive } = usePlayerPresentation();
  const offlineMinHeight = !isOnline
    ? placementBackend === 'overlay'
      ? OFFLINE_OVERLAY_MIN_HEIGHT
      : OFFLINE_ACCESSORY_MIN_HEIGHT
    : undefined;

  const onLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const { height } = e.nativeEvent.layout;
      if (playerBottomBarHeight != height) {
        setPlayerBottomBarHeight(height);
      }
    },
    [playerBottomBarHeight, setPlayerBottomBarHeight]
  );

  const barStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      playerPresentationContentReady.value ? playerPresentationProgress.value : 0,
      [0, 0.025, 0.14],
      [1, 0.6, 0],
      Extrapolation.CLAMP
    ),
    transform: [
      {
        translateY: interpolate(
          playerPresentationContentReady.value ? playerPresentationProgress.value : 0,
          [0, 1],
          [0, Math.min(playerBottomBarHeight * 0.38, 24)],
          Extrapolation.CLAMP
        ),
      },
      {
        scale: interpolate(
          playerPresentationContentReady.value ? playerPresentationProgress.value : 0,
          [0, 1],
          [1, 0.96],
          Extrapolation.CLAMP
        ),
      },
    ],
  }));

  const isVisible = useIsPlayerBottomBarVisible();

  if (!isVisible) {
    return <></>;
  }

  const isOverlay = placementBackend === 'overlay';
  const containerClassName = isOverlay ? 'absolute w-full' : 'h-full w-full';
  // iOS insets the bar to match its floating tab bar; Android's tab bar spans
  // the screen, so the bar only keeps a small margin there.
  const overlayInsetClassName = Platform.OS === 'android' ? 'px-2' : 'px-6';
  const contentContainerClassName = isOverlay
    ? `w-full flex-1 ${overlayInsetClassName} pb-2`
    : 'h-full w-full px-1.5';
  const mainSurfaceClassName = isOverlay ? 'px-3 pb-3 pt-2' : 'h-full';
  const shellChromeStyle =
    Platform.OS === 'ios'
      ? { boxShadow: '0 10px 22px rgba(2, 6, 23, 0.22)' }
      : { elevation: 10, shadowColor: '#020617' };
  const shellSurfaceClassName = `overflow-hidden rounded-3xl border ${
    Platform.OS === 'ios' && !isReduceTransparencyEnabled
      ? 'border-relisten-blue/30'
      : 'border-white/10'
  }`;
  const body = (
    <>
      {!isOnline && <OfflineBanner />}
      <View className={mainSurfaceClassName}>
        {sonosJoinLabel ? (
          <SonosJoinButton label={sonosJoinLabel} />
        ) : (
          <PlayerBottomBarContents placementBackend={placementBackend} />
        )}
      </View>
    </>
  );

  return (
    <Animated.View
      className={containerClassName}
      onLayout={onLayout}
      accessibilityElementsHidden={isPresentationActive}
      importantForAccessibility={isPresentationActive ? 'no-hide-descendants' : 'auto'}
      style={[
        { bottom: isOverlay ? placementOffset : undefined, minHeight: offlineMinHeight },
        barStyle,
      ]}
    >
      <View className={contentContainerClassName}>
        {isOverlay ? (
          <View className="rounded-3xl" style={shellChromeStyle}>
            {opaqueSurfaceColor ? (
              <View
                className={shellSurfaceClassName}
                style={{ backgroundColor: opaqueSurfaceColor }}
              >
                {body}
              </View>
            ) : (
              <BlurView
                className={shellSurfaceClassName}
                intensity={30}
                tint="systemChromeMaterialDark"
              >
                {body}
              </BlurView>
            )}
          </View>
        ) : (
          body
        )}
      </View>
    </Animated.View>
  );
}
