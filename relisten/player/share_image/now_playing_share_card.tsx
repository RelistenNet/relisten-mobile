import { Image, StyleSheet, Text, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import RelistenIcon from '@/assets/relisten_icon_v7.png';
import { playerPosterDate } from '@/relisten/player/ui/player_display_helpers';
import { trackDuration } from '@/relisten/util/duration';
import type { NowPlayingMoment } from './now_playing_moment';

/**
 * Sizes below are relisten.net's share card (src/features/share/ShareCard.tsx)
 * in its 1080px, drawn here in points at a third: captured at 1080 × 1080.
 */
const px = (n: number) => n / 3;

/** Square, so it sits whole in a chat or a timeline. Points, and the pixels it's captured at. */
export const SHARE_IMAGE_FRAME = {
  width: px(1080),
  height: px(1080),
  pixelWidth: 1080,
  pixelHeight: 1080,
};

const PAD = px(72);
const BRAND_INSET = px(56);
const QR_SIZE = px(190);
const GAP = px(60);

/** The now-playing screen's colours, as relisten.net's card has them. */
const NP = {
  ground: '#0b1820',
  glow: '#15404d',
  teal: '#6cb7cb',
  rule: 'rgba(108, 183, 203, 0.4)',
  dots: 'rgba(160, 190, 200, 0.35)',
  text: '#ffffff',
  muted: '#9aabb3',
  track: 'rgba(200, 208, 212, 0.45)',
  fill: '#5fc6ee',
  /** The teal at 80% on the ground, opaque, so phone cameras still read the code. */
  code: '#5a97a9',
};

function titleSize(title: string) {
  if (title.length > 32) return px(48);
  if (title.length > 20) return px(56);
  return px(66);
}

/**
 * The playing track as a square image, like the now-playing screen held
 * still: the show as its art sets it, then the track beside a code that opens
 * it at this moment, the scrubber and the times. Drawn at a fixed size,
 * unscaled by the listener's text size, so every share looks the same.
 */
export function NowPlayingShareCard({
  moment,
  onLogoLoad,
}: {
  moment: NowPlayingMoment;
  /** The corner icon has loaded, or failed to: either way the card is drawn. */
  onLogoLoad?: () => void;
}) {
  const { duration, elapsed, clip, playlist } = moment;
  const progress = duration && elapsed != null ? Math.min(1, Math.max(0, elapsed / duration)) : 0;
  const { day, month, year } = playerPosterDate(moment.displayDate);
  const venueLine = [moment.venueName, moment.location].filter(Boolean).join(' · ');
  const clipLabel =
    clip && (clip.start != null || clip.end != null)
      ? `Clip ${trackDuration(Math.floor(clip.start ?? 0))} – ${trackDuration(
          Math.floor(clip.end ?? duration ?? 0)
        )}`
      : null;
  const playlistLine = playlist
    ? `From “${playlist.name}”${playlist.ownerUsername ? ` by @${playlist.ownerUsername}` : ''}`
    : null;

  return (
    <View style={styles.card}>
      <Svg style={StyleSheet.absoluteFill}>
        <Defs>
          <RadialGradient id="glow" cx="50%" cy="24%" rx="70%" ry="45%">
            <Stop offset="0" stopColor={NP.glow} />
            <Stop offset="1" stopColor={NP.ground} />
          </RadialGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#glow)" />
      </Svg>

      {/* The show, as its art sets it. */}
      <View style={styles.show}>
        <Ruled>
          <Spaced text={moment.artistName} size={px(34)} color={NP.teal} />
        </Ruled>
        <View style={styles.date}>
          <View style={[styles.dateSide, styles.dateMonth]}>
            <Spaced text={month} size={px(56)} color={NP.teal} />
          </View>
          <View style={styles.dateRule} />
          <Text allowFontScaling={false} style={styles.day}>
            {day}
          </Text>
          <View style={styles.dateRule} />
          <View style={styles.dateSide}>
            <Spaced text={year} size={px(56)} color={NP.teal} />
          </View>
        </View>
        {moment.venueName ? (
          <Ruled>
            <Spaced text={moment.venueName} size={px(32)} color={NP.teal} shrink />
          </Ruled>
        ) : null}
        {moment.location ? <Spaced text={moment.location} size={px(24)} color={NP.text} /> : null}
      </View>

      <Dots />

      {/* The track, beside the QR code where the screen's buttons sit. */}
      <View style={styles.track}>
        <View style={styles.trackText}>
          <Text
            allowFontScaling={false}
            numberOfLines={2}
            style={[styles.title, { fontSize: titleSize(moment.title) }]}
          >
            {moment.title}
          </Text>
          <Text allowFontScaling={false} numberOfLines={1} style={styles.artist}>
            {moment.artistName}
          </Text>
          {venueLine ? (
            <Text allowFontScaling={false} numberOfLines={1} style={styles.venue}>
              {venueLine}
            </Text>
          ) : null}
          {playlistLine ? (
            <Text allowFontScaling={false} numberOfLines={1} style={styles.playlist}>
              {playlistLine}
            </Text>
          ) : null}
        </View>
        <QRCode
          value={moment.url}
          size={QR_SIZE}
          color={NP.code}
          backgroundColor="transparent"
          ecl="M"
        />
      </View>

      {/* The scrubber, and the times under it: only when sharing a moment. */}
      {elapsed != null && (
        <View style={styles.scrubber}>
          <View style={styles.bar}>
            <View style={[styles.fill, { width: `${progress * 100}%` }]} />
            <View style={[styles.thumb, { left: `${progress * 100}%` }]} />
          </View>
          <View style={styles.times}>
            <Text allowFontScaling={false} style={styles.time}>
              {trackDuration(elapsed)}
            </Text>
            {clipLabel ? (
              <Text allowFontScaling={false} style={styles.clip}>
                {clipLabel}
              </Text>
            ) : null}
            <Text allowFontScaling={false} style={styles.time}>
              {duration ? trackDuration(Math.floor(duration)) : ''}
            </Text>
          </View>
        </View>
      )}

      {/* Relisten, in the corner: its icon and where to find it. */}
      <View style={styles.brand}>
        <Image source={RelistenIcon} style={styles.icon} onLoadEnd={onLogoLoad} />
        <Text allowFontScaling={false} style={styles.site}>
          relisten.net
        </Text>
      </View>
    </View>
  );
}

/** Letter-spaced capitals, as the now-playing screen sets its labels. */
function Spaced({
  text,
  size,
  color,
  shrink = false,
}: {
  text: string;
  size: number;
  color: string;
  /** Fit a long name on its line rather than run into the rules. */
  shrink?: boolean;
}) {
  return (
    <Text
      allowFontScaling={false}
      numberOfLines={1}
      adjustsFontSizeToFit={shrink}
      minimumFontScale={0.6}
      style={[
        styles.spaced,
        shrink && styles.spacedShrink,
        // Spacing trails the last letter too. Pulling it out of the layout keeps
        // the text centred and lets a year fill its column without an ellipsis.
        { color, fontSize: size, letterSpacing: size * 0.3, marginRight: -size * 0.3 },
      ]}
    >
      {text.toUpperCase()}
    </Text>
  );
}

/** A label between two rules, across the card. */
function Ruled({ children }: { children: React.ReactNode }) {
  return (
    <View style={styles.ruled}>
      <View style={styles.rule} />
      {children}
      <View style={styles.rule} />
    </View>
  );
}

/** The screen's dotted rule between the show and the track. */
function Dots() {
  return (
    <View style={styles.dots}>
      {Array.from({ length: 64 }, (_, i) => (
        <View key={i} style={styles.dot} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    width: SHARE_IMAGE_FRAME.width,
    height: SHARE_IMAGE_FRAME.height,
    padding: PAD,
    gap: GAP,
    justifyContent: 'center',
    backgroundColor: NP.ground,
    overflow: 'hidden',
  },
  show: {
    alignItems: 'center',
    gap: px(14),
  },
  ruled: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: px(32),
  },
  rule: {
    flex: 1,
    minWidth: px(32),
    height: px(2),
    backgroundColor: NP.rule,
  },
  spaced: {
    fontWeight: '400',
  },
  spacedShrink: {
    flexShrink: 1,
  },
  date: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: px(40),
  },
  dateSide: {
    width: px(200),
    flexDirection: 'row',
  },
  dateMonth: {
    justifyContent: 'flex-end',
  },
  dateRule: {
    width: px(2),
    height: px(144),
    backgroundColor: NP.rule,
  },
  day: {
    color: NP.teal,
    fontSize: px(200),
    fontWeight: '300',
    lineHeight: px(200),
    fontVariant: ['tabular-nums'],
  },
  dots: {
    width: '100%',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  dot: {
    width: px(4),
    height: px(4),
    borderRadius: px(2),
    backgroundColor: NP.dots,
  },
  track: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: px(40),
  },
  trackText: {
    flex: 1,
    minWidth: 0,
    gap: px(10),
  },
  title: {
    color: NP.text,
    fontWeight: '700',
  },
  artist: {
    color: NP.text,
    fontSize: px(34),
  },
  venue: {
    color: NP.muted,
    fontSize: px(30),
  },
  playlist: {
    marginTop: px(4),
    color: NP.muted,
    fontSize: px(24),
  },
  scrubber: {
    gap: px(18),
  },
  bar: {
    width: '100%',
    height: px(10),
    borderRadius: px(5),
    backgroundColor: NP.track,
  },
  fill: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    borderRadius: px(5),
    backgroundColor: NP.fill,
  },
  thumb: {
    position: 'absolute',
    top: px(-12),
    width: px(34),
    height: px(34),
    marginLeft: px(-17),
    borderRadius: px(17),
    backgroundColor: NP.fill,
  },
  times: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  time: {
    color: NP.text,
    fontSize: px(30),
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  clip: {
    color: NP.muted,
    fontSize: px(30),
  },
  brand: {
    position: 'absolute',
    right: PAD,
    bottom: BRAND_INSET,
    flexDirection: 'row',
    alignItems: 'center',
    gap: px(14),
  },
  icon: {
    width: px(40),
    height: px(40),
    borderRadius: px(9),
  },
  site: {
    color: NP.muted,
    fontSize: px(24),
  },
});
