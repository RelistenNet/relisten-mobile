import { useState } from 'react';
import { type LayoutChangeEvent, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSharedValue } from 'react-native-reanimated';
import { RelistenBlue } from '@/relisten/relisten_blue';

const HANDLE_WIDTH = 14;
const HANDLE_HEIGHT = 36;
const BAR_HEIGHT = 6;

export type RangeEnd = 'start' | 'end';

/**
 * A bar across the whole file with a handle at each end of the range. Each
 * handle sits just outside the range (the start's right edge at the start, the
 * end's left edge at the end). Drag inside the selection to seek without
 * moving either handle. Times are milliseconds into the file.
 */
export function TrimRangeSlider({
  durationMs,
  startMs,
  endMs,
  playheadMs,
  onMove,
  onScrub,
  onSeek,
}: {
  durationMs: number;
  startMs: number;
  endMs: number;
  /** Where the track is playing, when it is: shown on the bar. */
  playheadMs?: number;
  onScrub: (ms?: number) => void;
  onSeek?: (ms: number) => void;
  /** Called as an end moves; the caller snaps it and stores the range. */
  onMove: (end: RangeEnd, ms: number) => void;
}) {
  const [width, setWidth] = useState(0);
  // What this drag moves, picked when the finger lands.
  const moving = useSharedValue<RangeEnd | 'seek'>('start');
  const origin = useSharedValue(0);

  // Touches arrive relative to the outer view, whose padding holds the handles.
  const msAt = (touchX: number) => {
    if (width <= 0) {
      return 0;
    }
    const ratio = Math.min(1, Math.max(0, (touchX - HANDLE_WIDTH) / width));
    return ratio * durationMs;
  };

  const seekTime = (x: number) => Math.round(Math.max(startMs, Math.min(endMs, msAt(x))));

  const pan = Gesture.Pan()
    .runOnJS(true)
    // Start on touch down, so a tap moves an end too.
    .minDistance(0)
    .onBegin((event) => {
      const ms = msAt(event.x);
      if (onSeek && ms > startMs && ms < endMs) {
        moving.set('seek');
        onScrub(seekTime(event.x));
        return;
      }
      const end: RangeEnd = ms - startMs <= endMs - ms ? 'start' : 'end';
      moving.set(end);
      // Grabbing a handle by its center must not shift a long recording
      // by dozens of seconds. Only taps away from the handles jump.
      const boundary = end === 'start' ? startMs : endMs;
      const onHandle = Math.abs(ms - boundary) * width <= HANDLE_WIDTH * durationMs;
      origin.set(onHandle ? boundary : ms);
      if (!onHandle) onMove(end, ms);
    })
    .onUpdate((event) => {
      const target = moving.get();
      if (target === 'seek') onScrub(seekTime(event.x));
      else if (width > 0) onMove(target, origin.get() + (event.translationX * durationMs) / width);
    })
    // On iOS a stationary tap lifts without activating the pan.
    .onTouchesUp((event) => {
      if (moving.get() === 'seek') onSeek?.(seekTime(event.changedTouches[0].x));
    })
    .onFinalize(() => {
      if (moving.get() === 'seek') onScrub(undefined);
    });

  const onLayout = (event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width);

  const x = (ms: number) => (durationMs > 0 ? (ms / durationMs) * width : 0);
  const startX = x(startMs);
  const endX = x(endMs);

  return (
    <GestureDetector gesture={pan}>
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="Trim range"
        // The fields below the bar are the accessible way to set each end.
        accessibilityHint="Use the Start and End fields to type a time."
        style={{ height: HANDLE_HEIGHT + 8, paddingHorizontal: HANDLE_WIDTH }}
      >
        <View onLayout={onLayout} className="flex-1 justify-center">
          {/* The whole file, under the range, so trimmed-off parts stay visible. */}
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
          {playheadMs !== undefined && (
            <View
              style={{ position: 'absolute', left: x(playheadMs) - 1, width: 2, height: 22 }}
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
