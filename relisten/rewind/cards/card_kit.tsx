import {
  Children,
  createContext,
  useContext,
  useState,
  type PropsWithChildren,
  type ReactNode,
} from 'react';
import {
  StyleSheet,
  useWindowDimensions,
  View,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Line } from 'react-native-svg';
import { Text } from '@/relisten/rewind/rewind_text';
import { DISPLAY_FONT, LEAD_FONT, MONO_BOLD } from '@/relisten/rewind/graphics/fonts';

export const CARD_PADDING_X = 24;

/**
 * Where a card is drawn, and how much of its top and bottom something else
 * covers. On screen the story's progress bars and buttons sit over the top.
 * A shared image is a 9:16 story frame, since Instagram and most story apps
 * crop anything taller, and those apps lay their own controls over its top
 * and bottom edges.
 */
export interface CardSurface {
  kind: 'screen' | 'share';
  /** Content starts below this. */
  insetTop: number;
  /** Content ends above this. */
  insetBottom: number;
  /** A footnote's distance from the bottom edge. */
  footnoteBottom: number;
}

export const SCREEN_SURFACE: CardSurface = {
  kind: 'screen',
  insetTop: 104,
  insetBottom: 84,
  footnoteBottom: 44,
};

/** The shared image's frame in points, rendered at 1080 × 1920 pixels. */
export const SHARE_FRAME = { width: 405, height: 720, pixelWidth: 1080, pixelHeight: 1920 };

export const SHARE_VIEWPORT: StoryViewport = {
  width: SHARE_FRAME.width,
  height: SHARE_FRAME.height,
  insetTop: 0,
  insetBottom: 0,
};

export const SHARE_SURFACE: CardSurface = {
  kind: 'share',
  insetTop: 76,
  insetBottom: 64,
  footnoteBottom: 44,
};

const CardSurfaceContext = createContext<CardSurface>(SCREEN_SURFACE);

export const CardSurfaceProvider = CardSurfaceContext.Provider;

export function useCardSurface() {
  return useContext(CardSurfaceContext);
}

/**
 * The area the story is drawn in and the insets the device takes from it:
 * the phone's screen, the phone-shaped window Rewind opens in on iPad, or
 * the share frame. Cards size themselves from this, never from the window.
 */
export interface StoryViewport {
  width: number;
  height: number;
  insetTop: number;
  insetBottom: number;
}

const StoryViewportContext = createContext<StoryViewport | undefined>(undefined);

export const StoryViewportProvider = StoryViewportContext.Provider;

/** The provided viewport, or the whole window and its safe-area insets. */
export function useStoryViewport(): StoryViewport {
  const window = useWindowDimensions();
  const insets = useSafeAreaInsets();
  return (
    useContext(StoryViewportContext) ?? {
      width: window.width,
      height: window.height,
      insetTop: insets.top,
      insetBottom: insets.bottom,
    }
  );
}

/** The drawable width inside a card, for charts sized in points. */
export function useCardContentWidth() {
  const { width } = useStoryViewport();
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
  const surface = useCardSurface();
  return (
    <View style={[styles.frame, { backgroundColor: background }]}>
      {backdrop}
      <View
        style={[
          styles.content,
          { paddingTop: surface.insetTop, paddingBottom: surface.insetBottom },
          style,
        ]}
      >
        {children}
      </View>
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
  const surface = useCardSurface();
  return (
    <Text style={[styles.footnote, { color, textAlign: align, bottom: surface.footnoteBottom }]}>
      {children}
    </Text>
  );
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
    fontFamily: MONO_BOLD,
    fontSize: 11,
    letterSpacing: 1,
    textTransform: 'uppercase',
    opacity: 0.75,
  },
});
