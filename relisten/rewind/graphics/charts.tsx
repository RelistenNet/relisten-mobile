import { StyleSheet, View } from 'react-native';
import { Text } from '@/relisten/rewind/rewind_text';
import Svg, {
  Circle,
  Defs,
  G,
  Line,
  LinearGradient,
  Path,
  RadialGradient,
  Rect,
  Stop,
  Text as SvgText,
} from 'react-native-svg';
import { MONO } from '@/relisten/rewind/graphics/fonts';

/** A full-bleed gradient behind a card. Stops are [offset 0–1, color]. */
export function CardGradient({
  kind,
  stops,
  center = { x: 0.5, y: 1.1 },
  radius = { x: 1.2, y: 0.7 },
  angle = 'vertical',
  size,
}: {
  /** Fixed size for off-screen captures; percentages can resolve short there. */
  size?: { width: number; height: number };
  kind: 'radial' | 'linear';
  stops: [number, string][];
  center?: { x: number; y: number };
  radius?: { x: number; y: number };
  angle?: 'vertical' | 'diagonal';
}) {
  return (
    <Svg
      style={StyleSheet.absoluteFill}
      width={size?.width ?? '100%'}
      height={size?.height ?? '100%'}
      preserveAspectRatio="none"
    >
      <Defs>
        {kind === 'radial' ? (
          <RadialGradient
            id="bg"
            cx={`${center.x * 100}%`}
            cy={`${center.y * 100}%`}
            rx={`${radius.x * 100}%`}
            ry={`${radius.y * 100}%`}
            fx={`${center.x * 100}%`}
            fy={`${center.y * 100}%`}
          >
            {stops.map(([offset, color]) => (
              <Stop key={offset} offset={offset} stopColor={color} />
            ))}
          </RadialGradient>
        ) : (
          <LinearGradient id="bg" x1="0" y1="0" x2={angle === 'diagonal' ? '1' : '0'} y2="1">
            {stops.map(([offset, color]) => (
              <Stop key={offset} offset={offset} stopColor={color} />
            ))}
          </LinearGradient>
        )}
      </Defs>
      <Rect
        x="0"
        y="0"
        width={size?.width ?? '100%'}
        height={size?.height ?? '100%'}
        fill="url(#bg)"
      />
    </Svg>
  );
}

/**
 * Plays per recording year as a histogram with a baseline and four axis
 * labels. Every year between the first and last has a slot, so gaps read as
 * gaps; the peak year is highlighted.
 */
export function YearHistogram({
  width,
  height = 130,
  years,
  peakYear,
  barColor,
  peakColor,
  labelColor,
}: {
  width: number;
  height?: number;
  years: { year: number; plays: number }[];
  peakYear?: number;
  barColor: string;
  peakColor: string;
  labelColor: string;
}) {
  const chartH = height - 18;
  const max = Math.max(1, ...years.map((entry) => entry.plays));
  const slot = width / Math.max(1, years.length);
  const gap = slot > 4 ? 1 : 0;
  const first = years[0]?.year;
  const last = years[years.length - 1]?.year;
  const ticks =
    first !== undefined && last !== undefined
      ? [0, 1 / 3, 2 / 3, 1].map((fraction) => Math.round(first + (last - first) * fraction))
      : [];

  return (
    <Svg width={width} height={height}>
      {years.map((entry, index) => {
        const barH = entry.plays === 0 ? 0 : Math.max(2, (entry.plays / max) * (chartH - 4));
        return (
          <Rect
            key={entry.year}
            x={index * slot + gap / 2}
            y={chartH - barH}
            width={Math.max(1, slot - gap)}
            height={barH}
            rx={Math.min(1.5, slot / 4)}
            fill={entry.year === peakYear ? peakColor : barColor}
          />
        );
      })}
      <Line
        x1={0}
        y1={chartH + 0.5}
        x2={width}
        y2={chartH + 0.5}
        stroke={labelColor}
        strokeOpacity={0.35}
      />
      {ticks.map((year, index) => (
        <SvgText
          key={`${year}-${index}`}
          x={
            index === 0
              ? 0
              : index === ticks.length - 1
                ? width
                : (width * index) / (ticks.length - 1)
          }
          y={height - 2}
          fontFamily={MONO}
          fontSize={10}
          fill={labelColor}
          fillOpacity={0.75}
          textAnchor={index === 0 ? 'start' : index === ticks.length - 1 ? 'end' : 'middle'}
        >
          {year}
        </SvgText>
      ))}
    </Svg>
  );
}

/** Plays by hour as bars radiating from a 24-hour dial; midnight at the top. */
export function HourClock({
  size,
  byHour,
  peakHour,
  barColor,
  peakColor,
  faceColor,
  labelColor,
}: {
  size: number;
  byHour: number[];
  peakHour: number;
  barColor: string;
  peakColor: string;
  faceColor: string;
  labelColor: string;
}) {
  const max = Math.max(1, ...byHour);
  const c = 100;
  const inner = 40;
  const reach = 54;
  return (
    <Svg width={size} height={size} viewBox="0 0 200 200">
      <Circle cx={c} cy={c} r={inner - 4} fill="none" stroke={faceColor} strokeWidth={1.5} />
      {byHour.map((count, hour) => {
        const angle = (hour / 24) * Math.PI * 2 - Math.PI / 2;
        return (
          <Path
            key={hour}
            d={clockBarPath(c, inner, inner + (count / max) * reach, angle, 3.5)}
            fill={hour === peakHour ? peakColor : barColor}
            fillOpacity={count === 0 ? 0.35 : 1}
          />
        );
      })}
      {(
        [
          ['12A', 0],
          ['6A', 6],
          ['12P', 12],
          ['6P', 18],
        ] as const
      ).map(([label, hour]) => {
        const angle = (hour / 24) * Math.PI * 2 - Math.PI / 2;
        return (
          <SvgText
            key={label}
            x={c + Math.cos(angle) * 24}
            y={c + Math.sin(angle) * 24 + 3.5}
            textAnchor="middle"
            fontFamily={MONO}
            fontSize={9}
            fill={labelColor}
            fillOpacity={0.75}
          >
            {label}
          </SvgText>
        );
      })}
    </Svg>
  );
}

/**
 * One clock bar: straight sides, a rounded outer end, and a base that follows
 * the dial's circle so it sits flush against it.
 */
function clockBarPath(c: number, base: number, reach: number, angle: number, halfWidth: number) {
  const ux = Math.cos(angle);
  const uy = Math.sin(angle);
  const nx = -uy;
  const ny = ux;
  const point = (along: number, side: number) =>
    `${(c + along * ux + side * nx).toFixed(2)} ${(c + along * uy + side * ny).toFixed(2)}`;

  // Where the bar's edges meet the circle, and where the rounded cap begins.
  const baseAlong = Math.sqrt(base * base - halfWidth * halfWidth);
  const capAlong = Math.max(baseAlong + halfWidth * 0.5, reach - halfWidth);
  return [
    `M ${point(baseAlong, -halfWidth)}`,
    `L ${point(capAlong, -halfWidth)}`,
    `A ${halfWidth} ${halfWidth} 0 0 1 ${point(capAlong, halfWidth)}`,
    `L ${point(baseAlong, halfWidth)}`,
    `A ${base} ${base} 0 0 0 ${point(baseAlong, -halfWidth)}`,
    'Z',
  ].join(' ');
}

/** Seven columns, Monday first, with the top day highlighted. */
export function WeekdayBars({
  width,
  height = 52,
  byWeekday,
  barColor,
  peakColor,
  labelColor,
}: {
  width: number;
  height?: number;
  /** Sunday-first counts, as `Date.getDay()` numbers them. */
  byWeekday: number[];
  barColor: string;
  peakColor: string;
  labelColor: string;
}) {
  const mondayFirst = [1, 2, 3, 4, 5, 6, 0].map((day) => byWeekday[day] ?? 0);
  const max = Math.max(1, ...mondayFirst);
  const peak = mondayFirst.indexOf(max);
  const chartH = height - 14;
  const slot = width / 7;
  return (
    <Svg width={width} height={height}>
      {mondayFirst.map((count, index) => {
        const barH = Math.max(3, (count / max) * chartH);
        return (
          <G key={index}>
            <Rect
              x={index * slot + 2}
              y={chartH - barH}
              width={slot - 4}
              height={barH}
              rx={3}
              fill={index === peak ? peakColor : barColor}
            />
            <SvgText
              x={index * slot + slot / 2}
              y={height - 1}
              textAnchor="middle"
              fontFamily={MONO}
              fontSize={10}
              fill={labelColor}
              fillOpacity={0.7}
            >
              {'MTWTFSS'[index]}
            </SvgText>
          </G>
        );
      })}
    </Svg>
  );
}

/**
 * The jam ring: a dashed outer track, a faint inner track, and an arc
 * filled in proportion to the track's length against one hour.
 */
export function JamRing({
  size,
  fraction,
  color,
  trackColor,
}: {
  size: number;
  fraction: number;
  color: string;
  trackColor: string;
}) {
  const r = 36;
  const circumference = 2 * Math.PI * r;
  const filled = Math.min(1, Math.max(0.02, fraction)) * circumference;
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100">
      <Circle
        cx={50}
        cy={50}
        r={45}
        fill="none"
        stroke={color}
        strokeWidth={2.5}
        strokeDasharray="1.5 4"
      />
      <Circle
        cx={50}
        cy={50}
        r={r}
        fill="none"
        stroke={trackColor}
        strokeOpacity={0.25}
        strokeWidth={5}
      />
      <Circle
        cx={50}
        cy={50}
        r={r}
        fill="none"
        stroke={color}
        strokeWidth={5}
        strokeDasharray={`${filled} ${circumference}`}
        strokeLinecap="round"
        transform="rotate(-90 50 50)"
      />
    </Svg>
  );
}

/**
 * Twelve months × four weeks, each column labeled with its month's initial;
 * a filled cell had at least one anniversary play.
 */
export function AnniversaryCalendar({
  width,
  hits,
  color,
}: {
  width: number;
  /** Cell indexes 0–47: month × 4 + week of month. */
  hits: Set<number>;
  color: string;
}) {
  const gap = 3;
  const cell = (width - gap * 11) / 12;
  const gridH = cell * 4 + gap * 3;
  return (
    <Svg width={width} height={gridH + 18}>
      {Array.from({ length: 48 }, (_, index) => {
        const month = Math.floor(index / 4);
        const week = index % 4;
        return (
          <Rect
            key={index}
            x={month * (cell + gap)}
            y={week * (cell + gap)}
            width={cell}
            height={cell}
            rx={2}
            fill={color}
            fillOpacity={hits.has(index) ? 1 : 0.12}
          />
        );
      })}
      {'JFMAMJJASOND'.split('').map((initial, month) => (
        <SvgText
          key={month}
          x={month * (cell + gap) + cell / 2}
          y={gridH + 14}
          textAnchor="middle"
          fontFamily={MONO}
          fontSize={10}
          fontWeight="bold"
          fill={color}
          fillOpacity={0.6}
        >
          {initial}
        </SvgText>
      ))}
    </Svg>
  );
}

/**
 * A shelf of small cassettes, twelve to a row, drawn in one SVG. Each has a
 * shell, a label window and two reel holes, enough to read as a tape at
 * 26 points wide.
 */
export function CassetteShelf({
  width,
  count,
  shell,
  window,
}: {
  width: number;
  count: number;
  shell: string;
  window: string;
}) {
  const perRow = 12;
  const gap = 4;
  const w = (width - gap * (perRow - 1)) / perRow;
  const h = w / 1.55;
  const rows = Math.ceil(count / perRow);
  return (
    <Svg width={width} height={rows * h + (rows - 1) * gap}>
      {Array.from({ length: count }, (_, index) => {
        const x = (index % perRow) * (w + gap);
        const y = Math.floor(index / perRow) * (h + gap);
        return (
          <G key={index}>
            <Rect x={x} y={y} width={w} height={h} rx={2} fill={shell} />
            <Rect
              x={x + w * 0.2}
              y={y + h * 0.3}
              width={w * 0.6}
              height={h * 0.34}
              rx={h * 0.17}
              fill={window}
            />
            <Circle cx={x + w * 0.36} cy={y + h * 0.47} r={h * 0.09} fill={shell} />
            <Circle cx={x + w * 0.64} cy={y + h * 0.47} r={h * 0.09} fill={shell} />
            <Path
              d={`M${x + w * 0.22} ${y + h} L${x + w * 0.28} ${y + h * 0.8} H${x + w * 0.72} L${x + w * 0.78} ${y + h} Z`}
              fill={window}
              fillOpacity={0.35}
            />
          </G>
        );
      })}
    </Svg>
  );
}

/** Horizontal bars for the version hunter: label above, bar and count below. */
export function VersionBars({
  rows,
  barColor,
  textColor,
}: {
  rows: { key: string; label: string; plays: number }[];
  barColor: string;
  textColor: string;
}) {
  const max = Math.max(1, ...rows.map((row) => row.plays));
  return (
    <View style={{ gap: 10 }}>
      {rows.map((row) => (
        <View key={row.key}>
          <BarLabel text={row.label} color={textColor} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 }}>
            <View style={{ flex: 1, height: 9 }}>
              <View
                style={{
                  width: `${Math.max(4, (row.plays / max) * 100)}%`,
                  height: 9,
                  borderRadius: 5,
                  backgroundColor: barColor,
                }}
              />
            </View>
            <BarLabel text={`×${row.plays}`} color={textColor} align="right" />
          </View>
        </View>
      ))}
    </View>
  );
}

function BarLabel({
  text,
  color,
  align = 'left',
}: {
  text: string;
  color: string;
  align?: 'left' | 'right';
}) {
  return (
    <Text
      numberOfLines={1}
      style={{
        fontFamily: MONO,
        fontSize: 12,
        fontWeight: '700',
        color,
        textAlign: align,
        minWidth: align === 'right' ? 34 : undefined,
      }}
    >
      {text}
    </Text>
  );
}
