import { Children, useState, type PropsWithChildren, type ReactNode } from 'react';
import {
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import Svg, { Line } from 'react-native-svg';
import { DISPLAY_FONT, LEAD_FONT, MONO_BOLD } from '@/relisten/rewind/graphics/fonts';

export const CARD_PADDING_X = 24;

/** The drawable width inside a card, for charts sized in points. */
export function useCardContentWidth() {
  const { width } = useWindowDimensions();
  return Math.min(width, 520) - CARD_PADDING_X * 2;
}

/**
 * A card's full-bleed background, with room for the story chrome at the top.
 * `backdrop` draws behind the content (a gradient or ruled paper).
 */
export function CardFrame({
  background,
  backdrop,
  style,
  children,
}: PropsWithChildren<{ background: string; backdrop?: ReactNode; style?: ViewStyle }>) {
  return (
    <View style={[styles.frame, { backgroundColor: background }]}>
      {backdrop}
      <View style={[styles.content, style]}>{children}</View>
    </View>
  );
}

/** The small all-caps mono line above a card's headline. */
export function Eyebrow({ color, children }: PropsWithChildren<{ color: string }>) {
  return <Text style={[styles.eyebrow, { color }]}>{children}</Text>;
}

/**
 * The widest an Archivo Extra Condensed Black capital runs, as a fraction of
 * the font size. Measured on device, rounded up so wide words (W, M) fit too.
 */
const DISPLAY_GLYPH_WIDTH = 0.56;

/**
 * Heavy condensed type for big numbers and names, as in the mockups.
 *
 * Text wraps between words, but iOS breaks a single word that is wider than
 * the line in the middle ("REWIND / ER") before `adjustsFontSizeToFit`
 * shrinks anything. So Display measures its width and caps the font size
 * at what fits the longest word on one line; the shrink-to-fit then only
 * handles text that needs more than `lines` lines.
 */
export function Display({
  color,
  size,
  children,
  style,
  lines = 2,
  uppercase = true,
}: PropsWithChildren<{
  color: string;
  size: number;
  style?: TextStyle;
  lines?: number;
  uppercase?: boolean;
}>) {
  const [width, setWidth] = useState<number>();
  const fontSize = width === undefined ? size : fitLongestWord(size, width, textOf(children));

  return (
    <View style={styles.displayBox} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      <Text
        style={[
          styles.display,
          {
            color,
            fontSize,
            lineHeight: Math.round(fontSize * 1.08),
            textTransform: uppercase ? 'uppercase' : 'none',
          },
          style,
        ]}
        numberOfLines={lines}
        adjustsFontSizeToFit
        minimumFontScale={0.5}
      >
        {children}
      </Text>
    </View>
  );
}

function fitLongestWord(size: number, width: number, text: string) {
  const longest = Math.max(1, ...text.split(/\s+/).map((word) => word.length));
  return Math.min(size, Math.floor(width / (longest * DISPLAY_GLYPH_WIDTH)));
}

function textOf(children: ReactNode): string {
  return Children.toArray(children)
    .filter((child) => typeof child === 'string' || typeof child === 'number')
    .join('');
}

/** A bold sentence-case lead-in, like "Your home venue". */
export function Lead({
  color,
  children,
  style,
}: PropsWithChildren<{ color: string; style?: TextStyle }>) {
  return <Text style={[styles.lead, { color }, style]}>{children}</Text>;
}

export function Body({
  color,
  children,
  style,
}: PropsWithChildren<{ color: string; style?: TextStyle }>) {
  return <Text style={[styles.body, { color }, style]}>{children}</Text>;
}

/** Bold inline emphasis inside Body. */
export function Strong({ children }: PropsWithChildren) {
  return <Text style={{ fontWeight: '800' }}>{children}</Text>;
}

/** A dashed horizontal rule; React Native can't dash a single border side. */
export function DashedRule({ color }: { color: string }) {
  return (
    <Svg height={1} width="100%">
      <Line x1="0" y1="0.5" x2="100%" y2="0.5" stroke={color} strokeDasharray="4 4" />
    </Svg>
  );
}

/** The mono caption pinned to the bottom of a card. */
export function Footnote({
  color,
  align = 'left',
  children,
}: PropsWithChildren<{ color: string; align?: 'left' | 'right' }>) {
  return <Text style={[styles.footnote, { color, textAlign: align }]}>{children}</Text>;
}

export const styles = StyleSheet.create({
  frame: {
    flex: 1,
    overflow: 'hidden',
  },
  content: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: CARD_PADDING_X,
    paddingTop: 104,
    paddingBottom: 84,
  },
  eyebrow: {
    fontFamily: MONO_BOLD,
    fontSize: 12,
    letterSpacing: 2,
    textTransform: 'uppercase',
    marginBottom: 10,
  },
  displayBox: {
    alignSelf: 'stretch',
  },
  display: {
    fontFamily: DISPLAY_FONT,
    letterSpacing: -0.5,
  },
  lead: {
    fontFamily: LEAD_FONT,
    fontSize: 26,
    lineHeight: 30,
  },
  body: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '500',
    marginTop: 12,
  },
  footnote: {
    position: 'absolute',
    left: CARD_PADDING_X,
    right: CARD_PADDING_X,
    bottom: 44,
    fontFamily: MONO_BOLD,
    fontSize: 11,
    letterSpacing: 1,
    textTransform: 'uppercase',
    opacity: 0.75,
  },
});
