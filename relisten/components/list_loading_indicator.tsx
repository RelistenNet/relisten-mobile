import { useEffect, useState } from 'react';
import { View, useWindowDimensions } from 'react-native';
import ContentLoader, { Rect } from 'react-content-loader/native';
import { useReducedMotion } from 'react-native-reanimated';
import { RelistenButton } from './relisten_button';

export type ListLayout = 'compact' | 'show' | 'track' | 'recording';

const heights = { compact: 64, show: 62, track: 54, recording: 206 };
const widths = [42, 54, 33, 48, 38];

export function ListLoadingIndicator({
  layout = 'compact',
  rows,
  onShowCached,
}: {
  layout?: ListLayout;
  rows?: number;
  onShowCached?: () => void;
}) {
  const { height, fontScale } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const pitch = Math.round(heights[layout] * Math.min(fontScale, 1.5));
  const count = rows ?? Math.min(16, Math.ceil(height / pitch));
  const [waiting, setWaiting] = useState(false);
  const hasCached = !!onShowCached;
  useEffect(() => {
    if (!hasCached) return;
    const timer = setTimeout(() => setWaiting(true), 1500);
    return () => clearTimeout(timer);
  }, [hasCached]);

  return (
    <View className="w-full px-4">
      {waiting && onShowCached && (
        <RelistenButton intent="outline" onPress={onShowCached}>
          Show cached results
        </RelistenButton>
      )}
      <View accessible accessibilityLabel="Loading" pointerEvents="none">
        <ContentLoader
          width="100%"
          height={count * pitch}
          animate={!reducedMotion}
          backgroundColor="#303744"
          foregroundColor="#444e5e"
          speed={2}
        >
          {Array.from({ length: count }, (_, i) => {
            const y = pitch * i + 12;
            const width = widths[i % widths.length] + '%';
            switch (layout) {
              case 'recording':
                return [
                  <Rect key={i + 'type'} x={44} y={y} width={40} height={20} rx={6} />,
                  <Rect key={i + 'rating'} x={96} y={y + 4} width="31%" height={12} rx={4} />,
                  <Rect key={i + 'time'} x="82%" y={y} width="18%" height={14} rx={4} />,
                  ...[0, 1, 2, 3].flatMap((j) => [
                    <Rect
                      key={i + 'label' + j}
                      x={24}
                      y={y + 46 + j * 30}
                      width={60}
                      height={9}
                      rx={3}
                    />,
                    <Rect
                      key={i + 'value' + j}
                      x={96}
                      y={y + 46 + j * 30}
                      width={widths[(i + j) % widths.length] + '%'}
                      height={10}
                      rx={3}
                    />,
                  ]),
                ];
              case 'track':
                return [
                  <Rect key={i + 'n'} y={y} width="5%" height={11} rx={3} />,
                  <Rect key={i + 'title'} x="10%" y={y} width={width} height={13} rx={4} />,
                  <Rect key={i + 'time'} x="87%" y={y} width="13%" height={11} rx={3} />,
                ];
              default:
                return [
                  <Rect
                    key={i + 'title'}
                    y={y}
                    width={layout === 'show' ? '31%' : width}
                    height={14}
                    rx={4}
                  />,
                  <Rect
                    key={i + 'meta'}
                    y={y + 23}
                    width={layout === 'show' ? width : '26%'}
                    height={9}
                    rx={3}
                  />,
                  <Rect key={i + 'count'} x="83%" y={y} width="16%" height={13} rx={5} />,
                  layout === 'show' && (
                    <Rect key={i + 'tapes'} x="73%" y={y + 23} width="26%" height={9} rx={3} />
                  ),
                ];
            }
          })}
        </ContentLoader>
      </View>
    </View>
  );
}
