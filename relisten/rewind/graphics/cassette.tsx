import { useEffect, useId } from 'react';
import { View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, ClipPath, Defs, G, Path, Rect, Text as SvgText } from 'react-native-svg';
import { HAND_FONT, MONO } from '@/relisten/rewind/graphics/fonts';

/**
 * A compact cassette drawn on a 160 × 100 grid: shell, screws, paper label,
 * tape window with two reels, and the head opening along the bottom edge.
 * Every Rewind cassette (icon, tape counter, cover, loading screen) is this
 * one drawing at a different size and palette.
 */
const VIEW_W = 160;
const VIEW_H = 100;
const REEL_LEFT = { x: 56, y: 38 };
const REEL_RIGHT = { x: 104, y: 38 };
const REEL_R = 11;

export interface CassettePalette {
  shell: string;
  label: string;
  stripe: string;
  window: string;
  tape: string;
  hub: string;
  ink: string;
}

export const CASSETTE_PALETTES = {
  relisten: {
    shell: '#0c2027',
    label: '#f3f0e2',
    stripe: '#3cdbff',
    window: '#04161b',
    tape: '#3a2416',
    hub: '#a2eeff',
    ink: '#0c1d22',
  },
  cover: {
    shell: '#0f4c5c',
    label: '#f3f0e2',
    stripe: '#3cdbff',
    window: '#04161b',
    tape: '#3a2416',
    hub: '#a2eeff',
    ink: '#0c1d22',
  },
  /** For small icons on dark teal, where the dark shells disappear. */
  bright: {
    shell: '#3cdbff',
    label: '#f3f0e2',
    stripe: '#ff7a1a',
    window: '#04161b',
    tape: '#3a2416',
    hub: '#f3f0e2',
    ink: '#0c1d22',
  },
  orange: {
    shell: '#1d0c00',
    label: '#ffe2c7',
    stripe: '#ff7a1a',
    window: '#0c0500',
    tape: '#5a2a0a',
    hub: '#ffb27a',
    ink: '#1d0c00',
  },
} satisfies Record<string, CassettePalette>;

export function Cassette({
  width,
  palette = CASSETTE_PALETTES.relisten,
  title,
  subtitle,
  spinning = false,
  detail = 'full',
}: {
  width: number;
  palette?: CassettePalette;
  /** Handwritten on the label. */
  title?: string;
  /** Small mono line under the title. */
  subtitle?: string;
  /** Turns the reels; off under Reduce Motion. */
  spinning?: boolean;
  /** 'icon' drops screws and label lines so small sizes stay crisp. */
  detail?: 'full' | 'icon';
}) {
  const clipId = `cassette-window-${useId().replace(/:/g, '')}`;
  const height = (width * VIEW_H) / VIEW_W;
  const scale = width / VIEW_W;

  return (
    <View style={{ width, height }}>
      <Svg width={width} height={height} viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}>
        <Rect x={1} y={1} width={158} height={98} rx={9} fill={palette.shell} />
        {detail === 'full' &&
          [
            [8, 8],
            [152, 8],
            [8, 92],
            [152, 92],
          ].map(([cx, cy]) => (
            <G key={`${cx}-${cy}`}>
              <Circle cx={cx} cy={cy} r={3} fill={palette.window} />
              <Path
                d={`M${cx - 1.8} ${cy} H${cx + 1.8}`}
                stroke={palette.hub}
                strokeOpacity={0.5}
                strokeWidth={0.8}
              />
            </G>
          ))}

        {/* Paper label with a colored stripe. */}
        <Rect x={14} y={8} width={132} height={60} rx={4} fill={palette.label} />
        <Rect x={14} y={61} width={132} height={7} fill={palette.stripe} />
        {detail === 'full' && !title && (
          <>
            <Path d="M22 18 H138" stroke={palette.ink} strokeOpacity={0.18} strokeWidth={1} />
          </>
        )}
        {title && (
          <SvgText
            x={22}
            y={21}
            fontFamily={HAND_FONT}
            fontSize={12}
            fill={palette.ink}
            transform="rotate(-1.5 22 21)"
          >
            {title}
          </SvgText>
        )}
        {subtitle && (
          <SvgText
            x={80}
            y={58}
            textAnchor="middle"
            fontFamily={MONO}
            fontSize={4.6}
            letterSpacing={0.6}
            fill={palette.ink}
            fillOpacity={0.6}
          >
            {subtitle}
          </SvgText>
        )}

        {/* Tape window: the left reel holds more tape than the right. */}
        <Defs>
          <ClipPath id={clipId}>
            <Rect x={38} y={26} width={84} height={24} rx={12} />
          </ClipPath>
        </Defs>
        <Rect x={38} y={26} width={84} height={24} rx={12} fill={palette.window} />
        <G clipPath={`url(#${clipId})`}>
          <Circle cx={REEL_LEFT.x} cy={REEL_LEFT.y} r={REEL_R + 6} fill={palette.tape} />
          <Circle cx={REEL_RIGHT.x} cy={REEL_RIGHT.y} r={REEL_R + 1} fill={palette.tape} />
        </G>
        <Rect
          x={38}
          y={26}
          width={84}
          height={24}
          rx={12}
          fill="none"
          stroke={palette.ink}
          strokeOpacity={0.4}
        />
        {!spinning && (
          <>
            <Reel cx={REEL_LEFT.x} cy={REEL_LEFT.y} palette={palette} />
            <Reel cx={REEL_RIGHT.x} cy={REEL_RIGHT.y} palette={palette} />
          </>
        )}

        {/* Head opening along the bottom. */}
        <Path d="M34 99 L42 78 H118 L126 99 Z" fill={palette.window} fillOpacity={0.55} />
        <Circle cx={54} cy={90} r={3.5} fill={palette.shell} />
        <Circle cx={106} cy={90} r={3.5} fill={palette.shell} />
        <Rect x={74} y={86} width={12} height={7} rx={1.5} fill={palette.shell} />
      </Svg>

      {spinning && (
        <>
          <SpinningReel center={REEL_LEFT} scale={scale} palette={palette} />
          <SpinningReel center={REEL_RIGHT} scale={scale} palette={palette} />
        </>
      )}
    </View>
  );
}

/** A reel hub with six teeth, centered at (cx, cy) in cassette units. */
function Reel({ cx, cy, palette }: { cx: number; cy: number; palette: CassettePalette }) {
  return (
    <G>
      <Circle cx={cx} cy={cy} r={REEL_R} fill={palette.hub} />
      <Circle cx={cx} cy={cy} r={REEL_R - 4.5} fill={palette.window} />
      {[0, 60, 120, 180, 240, 300].map((angle) => (
        <Rect
          key={angle}
          x={cx - 1.4}
          y={cy - REEL_R + 4}
          width={2.8}
          height={3.2}
          fill={palette.hub}
          transform={`rotate(${angle} ${cx} ${cy})`}
        />
      ))}
    </G>
  );
}

function SpinningReel({
  center,
  scale,
  palette,
}: {
  center: { x: number; y: number };
  scale: number;
  palette: CassettePalette;
}) {
  const reducedMotion = useReducedMotion();
  const rotation = useSharedValue(0);
  useEffect(() => {
    if (!reducedMotion) {
      rotation.set(withRepeat(withTiming(-360, { duration: 2400, easing: Easing.linear }), -1));
    }
  }, [reducedMotion, rotation]);
  const spin = useAnimatedStyle(() => ({ transform: [{ rotate: `${rotation.get()}deg` }] }));

  const size = REEL_R * 2 * scale;
  return (
    <Animated.View
      style={[
        {
          position: 'absolute',
          left: (center.x - REEL_R) * scale,
          top: (center.y - REEL_R) * scale,
          width: size,
          height: size,
        },
        spin,
      ]}
    >
      <Svg
        width={size}
        height={size}
        viewBox={`${center.x - REEL_R} ${center.y - REEL_R} ${REEL_R * 2} ${REEL_R * 2}`}
      >
        <Reel cx={center.x} cy={center.y} palette={palette} />
      </Svg>
    </Animated.View>
  );
}
