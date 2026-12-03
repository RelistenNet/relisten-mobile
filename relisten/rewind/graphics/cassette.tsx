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
import Svg, {
  Circle,
  ClipPath,
  Defs,
  G,
  Line,
  LinearGradient,
  Path,
  Rect,
  Stop,
  Text as SvgText,
} from 'react-native-svg';
import { DISPLAY_FONT, HAND_FONT, MONO_BOLD } from '@/relisten/rewind/graphics/fonts';

/**
 * A compact cassette on a 200 × 126 grid (a real cassette's proportions):
 * shell with screws, paper label with an A-side badge and two stripes, a
 * framed window centered in the label holding two equal tape packs with the tape running between
 * them, and the head opening along the bottom. Every Rewind cassette is this
 * one drawing at a different size and palette.
 */
const VIEW_W = 200;
const VIEW_H = 126;
const REEL_LEFT = { x: 72, y: 52 };
const REEL_RIGHT = { x: 128, y: 52 };
const HUB_R = 8;
const PACK_R = 16;

export interface CassettePalette {
  shell: string;
  shellShade: string;
  label: string;
  stripe: string;
  stripeAlt: string;
  window: string;
  tape: string;
  hub: string;
  ink: string;
}

export const CASSETTE_PALETTES = {
  relisten: {
    shell: '#16343d',
    shellShade: '#0c2027',
    label: '#f3f0e2',
    stripe: '#3cdbff',
    stripeAlt: '#ff7a1a',
    window: '#071a1f',
    tape: '#4a2c18',
    hub: '#e9fbff',
    ink: '#0c1d22',
  },
  cover: {
    shell: '#1d6578',
    shellShade: '#0f4252',
    label: '#f3f0e2',
    stripe: '#3cdbff',
    stripeAlt: '#ff7a1a',
    window: '#061a20',
    tape: '#4a2c18',
    hub: '#e9fbff',
    ink: '#0c1d22',
  },
  orange: {
    shell: '#2b1406',
    shellShade: '#160800',
    label: '#ffe9d1',
    stripe: '#ff7a1a',
    stripeAlt: '#ffd23f',
    window: '#0c0500',
    tape: '#6a3410',
    hub: '#ffe9d1',
    ink: '#1d0c00',
  },
} satisfies Record<string, CassettePalette>;

export function Cassette({
  width,
  palette = CASSETTE_PALETTES.relisten,
  title,
  subtitle,
  spinning = false,
}: {
  width: number;
  palette?: CassettePalette;
  /** Handwritten on the label. */
  title?: string;
  /** Small mono line under the window. */
  subtitle?: string;
  /** Turns the reels; off under Reduce Motion. */
  spinning?: boolean;
}) {
  const id = useId().replace(/:/g, '');
  const height = (width * VIEW_H) / VIEW_W;
  const scale = width / VIEW_W;

  return (
    <View style={{ width, height }}>
      <Svg width={width} height={height} viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}>
        <Defs>
          <LinearGradient id={`shell-${id}`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={palette.shell} />
            <Stop offset="1" stopColor={palette.shellShade} />
          </LinearGradient>
          <ClipPath id={`window-${id}`}>
            <Rect x={52} y={41} width={96} height={22} rx={11} />
          </ClipPath>
        </Defs>

        {/* Shell, with a faint inner bevel. */}
        <Rect x={2} y={2} width={196} height={122} rx={11} fill={`url(#shell-${id})`} />
        <Rect
          x={6}
          y={6}
          width={188}
          height={114}
          rx={8}
          fill="none"
          stroke="#ffffff"
          strokeOpacity={0.08}
        />
        {[
          [10, 10],
          [190, 10],
          [10, 116],
          [190, 116],
          [100, 117],
        ].map(([cx, cy]) => (
          <Screw key={`${cx}-${cy}`} cx={cx} cy={cy} palette={palette} />
        ))}

        {/*
          Paper label: an A-side badge and a written title on a rule above the
          window, two stripes running behind the window, a small line below.
        */}
        <Rect x={18} y={10} width={164} height={76} rx={5} fill={palette.label} />
        <Rect x={18} y={47} width={164} height={7} fill={palette.stripe} />
        <Rect x={18} y={56} width={164} height={3} fill={palette.stripeAlt} />
        <Circle cx={30} cy={22} r={7} fill={palette.ink} />
        <SvgText
          x={30}
          y={25.6}
          textAnchor="middle"
          fontFamily={DISPLAY_FONT}
          fontSize={10}
          fill={palette.label}
        >
          A
        </SvgText>
        <Line x1={42} y1={29} x2={174} y2={29} stroke={palette.ink} strokeOpacity={0.22} />
        {title && (
          <SvgText x={43} y={26.5} fontFamily={HAND_FONT} fontSize={12} fill={palette.ink}>
            {title}
          </SvgText>
        )}
        {subtitle && (
          <SvgText
            x={100}
            y={79}
            textAnchor="middle"
            fontFamily={MONO_BOLD}
            fontSize={5}
            letterSpacing={0.8}
            fill={palette.ink}
            fillOpacity={0.65}
          >
            {subtitle}
          </SvgText>
        )}

        {/* Window, centered in the label: a frame, the tape packs and the run between them. */}
        <Rect x={48} y={38} width={104} height={28} rx={14} fill={palette.ink} />
        <Rect x={52} y={41} width={96} height={22} rx={11} fill={palette.window} />
        <G clipPath={`url(#window-${id})`}>
          <Circle cx={REEL_LEFT.x} cy={REEL_LEFT.y} r={PACK_R} fill={palette.tape} />
          <Circle cx={REEL_RIGHT.x} cy={REEL_RIGHT.y} r={PACK_R} fill={palette.tape} />
          <Rect
            x={REEL_LEFT.x}
            y={61}
            width={REEL_RIGHT.x - REEL_LEFT.x}
            height={1.6}
            fill={palette.tape}
          />
          {[94, 97, 100, 103, 106].map((x) => (
            <Line
              key={x}
              x1={x}
              y1={x === 100 ? 44 : 45.5}
              x2={x}
              y2={x === 100 ? 51 : 49.5}
              stroke={palette.hub}
              strokeOpacity={0.35}
              strokeWidth={0.8}
            />
          ))}
        </G>
        {!spinning && (
          <>
            <Hub cx={REEL_LEFT.x} cy={REEL_LEFT.y} palette={palette} />
            <Hub cx={REEL_RIGHT.x} cy={REEL_RIGHT.y} palette={palette} />
          </>
        )}

        {/* Head opening: capstan holes, the center pad and guide notches. */}
        <Path d="M50 124 L60 93 H140 L150 124 Z" fill={palette.shellShade} />
        <Path d="M50 124 L60 93 H140 L150 124" fill="none" stroke="#ffffff" strokeOpacity={0.08} />
        <Circle cx={74} cy={108} r={5} fill={palette.window} />
        <Circle cx={126} cy={108} r={5} fill={palette.window} />
        <Rect x={92} y={101} width={16} height={9} rx={2} fill={palette.window} />
        <Rect x={63} y={114} width={5} height={5} rx={1} fill={palette.window} />
        <Rect x={132} y={114} width={5} height={5} rx={1} fill={palette.window} />
      </Svg>

      {spinning && (
        <>
          <SpinningHub center={REEL_LEFT} scale={scale} palette={palette} />
          <SpinningHub center={REEL_RIGHT} scale={scale} palette={palette} />
        </>
      )}
    </View>
  );
}

function Screw({ cx, cy, palette }: { cx: number; cy: number; palette: CassettePalette }) {
  return (
    <G>
      <Circle
        cx={cx}
        cy={cy}
        r={3.4}
        fill={palette.shellShade}
        stroke="#000000"
        strokeOpacity={0.35}
        strokeWidth={0.6}
      />
      <Line
        x1={cx - 2}
        y1={cy}
        x2={cx + 2}
        y2={cy}
        stroke="#ffffff"
        strokeOpacity={0.35}
        strokeWidth={0.8}
      />
      <Line
        x1={cx}
        y1={cy - 2}
        x2={cx}
        y2={cy + 2}
        stroke="#ffffff"
        strokeOpacity={0.35}
        strokeWidth={0.8}
      />
    </G>
  );
}

/** A reel hub with six teeth, centered at (cx, cy) in cassette units. */
function Hub({ cx, cy, palette }: { cx: number; cy: number; palette: CassettePalette }) {
  return (
    <G>
      <Circle cx={cx} cy={cy} r={HUB_R} fill={palette.hub} />
      <Circle cx={cx} cy={cy} r={HUB_R - 3.2} fill={palette.window} />
      {[0, 60, 120, 180, 240, 300].map((angle) => (
        <Rect
          key={angle}
          x={cx - 1}
          y={cy - HUB_R + 2.4}
          width={2}
          height={2.6}
          rx={0.4}
          fill={palette.hub}
          transform={`rotate(${angle} ${cx} ${cy})`}
        />
      ))}
    </G>
  );
}

function SpinningHub({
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

  const size = HUB_R * 2 * scale;
  return (
    <Animated.View
      style={[
        {
          position: 'absolute',
          left: (center.x - HUB_R) * scale,
          top: (center.y - HUB_R) * scale,
          width: size,
          height: size,
        },
        spin,
      ]}
    >
      <Svg
        width={size}
        height={size}
        viewBox={`${center.x - HUB_R} ${center.y - HUB_R} ${HUB_R * 2} ${HUB_R * 2}`}
      >
        <Hub cx={center.x} cy={center.y} palette={palette} />
      </Svg>
    </Animated.View>
  );
}
