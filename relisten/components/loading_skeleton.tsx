import { useEffect } from 'react';
import { Animated, useAnimatedValue } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import Svg, { type SvgProps } from 'react-native-svg';

// Keep the SVG static. RN 0.89's native animation driver expects numeric
// interpolation ranges and crashes on the old gradient's percentage strings.
export function LoadingSkeleton(props: SvgProps) {
  const opacity = useAnimatedValue(1);
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    if (reducedMotion) return;

    const pulse = Animated.loop(
      Animated.sequence(
        [0.65, 1].map((toValue) =>
          Animated.timing(opacity, {
            toValue,
            duration: 1000,
            isInteraction: false,
            useNativeDriver: true,
          })
        )
      )
    );
    pulse.start();
    return () => pulse.stop();
  }, [opacity, reducedMotion]);

  return (
    <Animated.View style={{ opacity: reducedMotion ? 1 : opacity }}>
      <Svg {...props} />
    </Animated.View>
  );
}
