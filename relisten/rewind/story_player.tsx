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
import { AccessibilityInfo, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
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
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const CARD_MS = 7000;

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
  /** Shares the card on screen; the story holds on it until the call settles. */
  onShare?: (card: RefObject<ComponentRef<typeof View> | null>) => Promise<void>;
  /** What VoiceOver reads for each card. */
  cardLabel: (index: number) => string;
}) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const screenReader = useScreenReaderEnabled();
  const autoAdvance = !reducedMotion && !screenReader;

  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [sharing, setSharing] = useState(false);
  const progress = useSharedValue(0);
  const cardRef = useRef<ComponentRef<typeof View>>(null);

  const share = async () => {
    if (!onShare || sharing) {
      return;
    }
    setSharing(true);
    await onShare(cardRef);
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
      <Animated.View
        key={index}
        style={StyleSheet.absoluteFill}
        entering={reducedMotion ? undefined : FadeIn.duration(120)}
        accessible
        accessibilityLabel={cardLabel(index)}
      >
        <View ref={cardRef} collapsable={false} style={StyleSheet.absoluteFill}>
          {renderCard(index)}
        </View>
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
          goTo(index > 0 && locationX < width / 3 ? index - 1 : index + 1);
        }}
      />

      <View style={[styles.chrome, { paddingTop: insets.top + 8 }]} pointerEvents="box-none">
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
          {onShare && <ChromeButton icon="share-variant" label="Share this card" onPress={share} />}
          <ChromeButton icon="close" label="Close Rewind" onPress={onClose} />
        </View>
      </View>

      {!autoAdvance && (
        <View
          style={[styles.stepper, { paddingBottom: insets.bottom + 16 }]}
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
