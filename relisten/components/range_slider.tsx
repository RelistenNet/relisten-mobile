import { useRef, useState } from 'react';
import { type LayoutChangeEvent, View } from 'react-native';
import {
  GestureDetector,
  useCompetingGestures,
  usePanGesture,
  useTapGesture,
} from 'react-native-gesture-handler';
import { RelistenBlue } from '@/relisten/relisten_blue';

const HANDLE_WIDTH = 14;
const HANDLE_HEIGHT = 36;
const BAR_HEIGHT = 6;

export type RangeEnd = 'start' | 'end';

/** Each handle sits just outside its boundary. Only audio callers enable seeking. */
export function RangeSlider({
  span,
  start,
  end: endValue,
  playhead,
  onMove,
  onScrub,
  onSeek,
}: {
  span: number;
  start: number;
  end: number;
  /** Where the track is playing, when it is: shown on the bar. */
  playhead?: number;
  onScrub?: (value?: number) => void;
  onSeek?: (value: number) => void;
  /** Called as an end moves; the caller snaps it and stores the range. */
  onMove: (end: RangeEnd, value: number) => void;
}) {
  const [width, setWidth] = useState(0);
  // All callbacks run on JS. A tap can begin and end before a shared value
  // has reached the UI thread, so read the drag target synchronously.
  const drag = useRef<{ end: RangeEnd; origin: number } | 'seek' | undefined>(undefined);

  // Touches arrive relative to the outer view, whose padding holds the handles.
  const valueAt = (touchX: number) => {
    if (width <= 0) {
      return 0;
    }
    const ratio = Math.min(1, Math.max(0, (touchX - HANDLE_WIDTH) / width));
    return ratio * span;
  };

  const seekTime = (x: number) => Math.round(Math.max(start, Math.min(endValue, valueAt(x))));

  function handleAt(value: number) {
    const end: RangeEnd = value - start <= endValue - value ? 'start' : 'end';
    // Grabbing a handle by its center must not shift a long recording
    // by dozens of seconds. Only taps away from the handles jump.
    const boundary = end === 'start' ? start : endValue;
    const onHandle = Math.abs(value - boundary) * width <= HANDLE_WIDTH * span;
    return { end, origin: onHandle ? boundary : value, onHandle };
  }

  // Audio scrubs start on contact. In a filter form, wait for a tap or
  // horizontal drag so scrolling past the slider cannot change the range.
  const tap = useTapGesture({
    disableReanimated: true,
    enabled: !onScrub,
    maxDistance: 8,
    onActivate: ({ x }) => {
      const target = handleAt(valueAt(x));
      if (!target.onHandle) onMove(target.end, target.origin);
    },
  });
  const pan = usePanGesture({
    disableReanimated: true,
    minDistance: onScrub ? 0 : undefined,
    activeOffsetX: onScrub ? undefined : [-8, 8],
    failOffsetY: onScrub ? undefined : [-8, 8],
    onBegin: (event) => {
      const value = valueAt(event.x);
      if (onSeek && value > start && value < endValue) {
        drag.current = 'seek';
        onScrub?.(seekTime(event.x));
        return;
      }
      const target = handleAt(value);
      drag.current = target;
      if (onScrub && !target.onHandle) onMove(target.end, value);
    },
    onUpdate: (event) => {
      const target = drag.current;
      if (target === 'seek') onScrub?.(seekTime(event.x));
      else if (target && width > 0) {
        onMove(target.end, target.origin + (event.translationX * span) / width);
      }
    },
    // On iOS a stationary tap lifts without activating the pan.
    onTouchesUp: (event) => {
      if (drag.current === 'seek') onSeek?.(seekTime(event.changedTouches[0].x));
    },
    onFinalize: () => {
      if (drag.current === 'seek') onScrub?.(undefined);
      drag.current = undefined;
    },
  });
  const gesture = useCompetingGestures(tap, pan);

  const onLayout = (event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width);

  const x = (value: number) => (span > 0 ? (value / span) * width : 0);
  const startX = x(start);
  const endX = x(endValue);

  return (
    <GestureDetector gesture={gesture}>
      <View
        accessible={!!onScrub}
        accessibilityRole={onScrub ? 'adjustable' : undefined}
        accessibilityLabel={onScrub ? 'Trim range' : undefined}
        // The fields below the bar are the accessible way to set each end.
        accessibilityHint={onScrub ? 'Use the Start and End fields to type a time.' : undefined}
        style={{ height: HANDLE_HEIGHT + 8, paddingHorizontal: HANDLE_WIDTH }}
      >
        <View onLayout={onLayout} className="flex-1 justify-center">
          <View
            style={{ height: BAR_HEIGHT, borderRadius: BAR_HEIGHT / 2 }}
            className="bg-white/40"
          />
          <View
            style={{
              position: 'absolute',
              left: startX,
              width: Math.max(0, endX - startX),
              height: BAR_HEIGHT,
              backgroundColor: RelistenBlue[400],
            }}
          />
          {playhead !== undefined && (
            <View
              style={{ position: 'absolute', left: x(playhead) - 1, width: 2, height: 22 }}
              className="bg-white"
            />
          )}
          <Handle left={startX - HANDLE_WIDTH} side="start" />
          <Handle left={endX} side="end" />
        </View>
      </View>
    </GestureDetector>
  );
}

function Handle({ left, side }: { left: number; side: RangeEnd }) {
  const radius = 6;
  return (
    <View
      style={{
        position: 'absolute',
        left,
        width: HANDLE_WIDTH,
        height: HANDLE_HEIGHT,
        backgroundColor: RelistenBlue[300],
        borderTopLeftRadius: side === 'start' ? radius : 0,
        borderBottomLeftRadius: side === 'start' ? radius : 0,
        borderTopRightRadius: side === 'end' ? radius : 0,
        borderBottomRightRadius: side === 'end' ? radius : 0,
      }}
    />
  );
}
