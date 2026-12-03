import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
  type RefObject,
} from 'react';
import { AccessibilityInfo, Platform, Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  FadeIn,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import {
  CardSurfaceProvider,
  SHARE_FRAME,
  SHARE_SURFACE,
  SHARE_VIEWPORT,
  StoryViewportProvider,
  useStoryViewport,
} from '@/relisten/rewind/cards/card_kit';

const CARD_MS = 7000;

/** iOS's share symbol is a box with an arrow out of the top; Android's is three linked dots. */
const SHARE_ICON = Platform.OS === 'ios' ? 'export-variant' : 'share-variant';

/** Display text measures itself after the first layout pass, then resizes. */
function waitForShareFrameLayout() {
  return new Promise((resolve) => setTimeout(resolve, 250));
}

/**
 * Full-screen story playback: progress bars, tap the right or left of the
 * screen to move, hold to pause, about seven seconds per card. With Reduce
 * Motion or VoiceOver on, cards don't advance on their own and explicit
 * previous and next buttons appear.
 */
export function StoryPlayer({
  count,
  renderCard,
  onClose,
  onShare,
  cardLabel,
  isLightCard,
}: {
  /** Light cards get dark progress bars so they stay visible. */
  isLightCard?: (index: number) => boolean;
  count: number;
  renderCard: (index: number) => ReactNode;
  onClose: () => void;
  /**
   * Shares a card, given the 9:16 frame it is drawn in for sharing and its
   * index. The story holds on the card until the call settles.
   */
  onShare?: (frame: RefObject<ComponentRef<typeof View> | null>, index: number) => Promise<void>;
  /** What VoiceOver reads for each card. */
  cardLabel: (index: number) => string;
}) {
  const viewport = useStoryViewport();
  const reducedMotion = useReducedMotion();
  const screenReader = useScreenReaderEnabled();
  const autoAdvance = !reducedMotion && !screenReader;

  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [sharing, setSharing] = useState(false);
  const progress = useSharedValue(0);
  const shareFrameRef = useRef<ComponentRef<typeof View>>(null);

  // Sharing mounts a second copy of the card in a 9:16 frame behind the one
  // on screen, waits for it to lay out, and hands that frame over to capture.
  const share = async () => {
    if (!onShare || sharing) {
      return;
    }
    setSharing(true);
    await waitForShareFrameLayout();
    await onShare(shareFrameRef, index);
    setSharing(false);
  };

  const goTo = useCallback(
    (next: number) => {
      if (next < 0 || next >= count) {
        return;
      }
      void Haptics.selectionAsync();
      progress.set(0);
      setIndex(next);
    },
    [count, progress]
  );

  const advance = useCallback(() => goTo(index + 1), [goTo, index]);

  // Runs the current card's timer from wherever its progress stands.
  useEffect(() => {
    if (!autoAdvance || paused || sharing) {
      cancelAnimation(progress);
      return;
    }
    const remaining = (1 - progress.get()) * CARD_MS;
    progress.set(
      withTiming(1, { duration: remaining, easing: Easing.linear }, (finished) => {
        if (finished) {
          runOnJS(advance)();
        }
      })
    );
    return () => cancelAnimation(progress);
  }, [autoAdvance, paused, sharing, index, advance, progress]);

  return (
    <View style={styles.root}>
      {sharing && (
        <View
          ref={shareFrameRef}
          collapsable={false}
          pointerEvents="none"
          style={styles.shareFrame}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <StoryViewportProvider value={SHARE_VIEWPORT}>
            <CardSurfaceProvider value={SHARE_SURFACE}>{renderCard(index)}</CardSurfaceProvider>
          </StoryViewportProvider>
        </View>
      )}

      <Animated.View
        key={index}
        style={StyleSheet.absoluteFill}
        entering={reducedMotion ? undefined : FadeIn.duration(120)}
        accessible
        accessibilityLabel={cardLabel(index)}
      >
        {renderCard(index)}
      </Animated.View>

      {/*
        The tap layer sits above the card rather than wrapping it: the card
        remounts on every change, which would cancel a press in flight.
      */}
      <Pressable
        style={StyleSheet.absoluteFill}
        accessible={false}
        delayLongPress={300}
        onLongPress={() => setPaused(true)}
        onPressOut={() => setPaused(false)}
        onPress={(event) => {
          const { locationX } = event.nativeEvent;
          // The left third goes back; the rest goes forward. On the first card
          // there's nothing to go back to, so every tap goes forward.
          goTo(index > 0 && locationX < viewport.width / 3 ? index - 1 : index + 1);
        }}
      />

      <View style={[styles.chrome, { paddingTop: viewport.insetTop + 8 }]} pointerEvents="box-none">
        <View
          style={styles.bars}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          {Array.from({ length: count }, (_, bar) => (
            <ProgressBar
              key={bar}
              state={bar < index ? 'done' : bar > index ? 'todo' : progress}
              dark={isLightCard?.(index) ?? false}
            />
          ))}
        </View>
        <View style={styles.buttons} pointerEvents="box-none">
          {onShare && <ChromeButton icon={SHARE_ICON} label="Share this card" onPress={share} />}
          <ChromeButton icon="close" label="Close Rewind" onPress={onClose} />
        </View>
      </View>

      {!autoAdvance && (
        <View
          style={[styles.stepper, { paddingBottom: viewport.insetBottom + 16 }]}
          pointerEvents="box-none"
        >
          <ChromeButton
            icon="chevron-left"
            label="Previous card"
            onPress={() => goTo(index - 1)}
            disabled={index === 0}
          />
          <ChromeButton
            icon="chevron-right"
            label="Next card"
            onPress={() => goTo(index + 1)}
            disabled={index === count - 1}
          />
        </View>
      )}
    </View>
  );
}

function ProgressBar({
  state,
  dark,
}: {
  state: 'done' | 'todo' | SharedValue<number>;
  dark: boolean;
}) {
  const fill = useAnimatedStyle(() => {
    const value = state === 'done' ? 1 : state === 'todo' ? 0 : state.get();
    return { width: `${value * 100}%` };
  });
  return (
    <View style={[styles.bar, dark && styles.barOnLight]}>
      <Animated.View style={[styles.barFill, dark && styles.barFillOnLight, fill]} />
    </View>
  );
}

function ChromeButton({
  icon,
  label,
  onPress,
  disabled,
}: {
  icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={10}
      style={[styles.chromeButton, disabled && { opacity: 0.35 }]}
    >
      <MaterialCommunityIcons name={icon} size={22} color="white" />
    </Pressable>
  );
}

function useScreenReaderEnabled() {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    void AccessibilityInfo.isScreenReaderEnabled().then(setEnabled);
    const subscription = AccessibilityInfo.addEventListener('screenReaderChanged', setEnabled);
    return () => subscription.remove();
  }, []);
  return enabled;
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#001d24',
  },
  shareFrame: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: SHARE_FRAME.width,
    height: SHARE_FRAME.height,
  },
  chrome: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    paddingHorizontal: 12,
  },
  bars: {
    flexDirection: 'row',
    gap: 4,
  },
  bar: {
    flex: 1,
    height: 3,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.3)',
    overflow: 'hidden',
  },
  barFill: {
    height: 3,
    backgroundColor: 'white',
  },
  barOnLight: {
    backgroundColor: 'rgba(0,0,0,0.15)',
  },
  barFillOnLight: {
    backgroundColor: '#10070f',
  },
  buttons: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 10,
  },
  chromeButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(0,0,0,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepper: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
  },
});
