import type { PropsWithChildren } from 'react';
import { Platform, StyleSheet, Text, View, type TextStyle, type ViewStyle } from 'react-native';

export const MONO = Platform.select({ ios: 'Menlo', default: 'monospace' });

/** A card's full-bleed background, with room for the story chrome at the top. */
export function CardFrame({
  background,
  style,
  children,
}: PropsWithChildren<{ background: string; style?: ViewStyle }>) {
  return <View style={[styles.frame, { backgroundColor: background }, style]}>{children}</View>;
}

/** The small all-caps line above a card's headline. */
export function Eyebrow({ color, children }: PropsWithChildren<{ color: string }>) {
  return <Text style={[styles.eyebrow, { color }]}>{children}</Text>;
}

export function Headline({
  color,
  size = 40,
  children,
  style,
}: PropsWithChildren<{ color: string; size?: number; style?: TextStyle }>) {
  return (
    <Text
      style={[styles.headline, { color, fontSize: size, lineHeight: size * 1.05 }, style]}
      numberOfLines={3}
      adjustsFontSizeToFit
    >
      {children}
    </Text>
  );
}

export function Body({
  color,
  children,
  style,
}: PropsWithChildren<{ color: string; style?: TextStyle }>) {
  return <Text style={[styles.body, { color }, style]}>{children}</Text>;
}

/** A ranked line: "1  Name ............ 42". */
export function RankRow({
  rank,
  title,
  detail,
  value,
  color,
  muted,
}: {
  rank?: number;
  title: string;
  detail?: string;
  value?: string;
  color: string;
  muted: string;
}) {
  return (
    <View style={styles.rankRow}>
      {rank !== undefined && <Text style={[styles.rank, { color: muted }]}>{rank}</Text>}
      <View style={styles.rankText}>
        <Text style={[styles.rankTitle, { color }]} numberOfLines={2}>
          {title}
        </Text>
        {detail ? (
          <Text style={[styles.rankDetail, { color: muted }]} numberOfLines={1}>
            {detail}
          </Text>
        ) : null}
      </View>
      {value ? <Text style={[styles.rankValue, { color }]}>{value}</Text> : null}
    </View>
  );
}

/** A small note at the bottom of a card, such as song coverage. */
export function Footnote({ color, children }: PropsWithChildren<{ color: string }>) {
  return <Text style={[styles.footnote, { color }]}>{children}</Text>;
}

export const styles = StyleSheet.create({
  frame: {
    flex: 1,
    paddingHorizontal: 28,
    paddingTop: 96,
    paddingBottom: 40,
  },
  eyebrow: {
    fontFamily: MONO,
    fontSize: 13,
    letterSpacing: 2,
    textTransform: 'uppercase',
    marginBottom: 12,
  },
  headline: {
    fontWeight: '900',
    letterSpacing: -1,
  },
  body: {
    fontSize: 18,
    lineHeight: 25,
    fontWeight: '500',
    marginTop: 12,
  },
  rankRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    gap: 12,
  },
  rank: {
    fontFamily: MONO,
    fontSize: 16,
    width: 18,
  },
  rankText: {
    flex: 1,
  },
  rankTitle: {
    fontSize: 18,
    fontWeight: '700',
  },
  rankDetail: {
    fontSize: 13,
    marginTop: 2,
  },
  rankValue: {
    fontFamily: MONO,
    fontSize: 16,
  },
  footnote: {
    marginTop: 'auto',
    fontSize: 13,
    fontFamily: MONO,
  },
});
