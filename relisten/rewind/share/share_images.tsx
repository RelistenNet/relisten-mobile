import type { ComponentRef, Ref } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Line } from 'react-native-svg';
import type { RewindStats } from '@/relisten/rewind/compute_rewind';
import { Cassette, CASSETTE_PALETTES } from '@/relisten/rewind/graphics/cassette';
import { CardGradient } from '@/relisten/rewind/graphics/charts';
import { DISPLAY_FONT, HAND_FONT, MONO, MONO_BOLD } from '@/relisten/rewind/graphics/fonts';
import { formatCount, formatShortShowDate, formatShowDate } from '@/relisten/rewind/rewind_format';

/**
 * Share images are laid out at 360 × 640 points and captured at 1080 × 1920
 * pixels, the size Instagram and Messages stories expect.
 */
export const SHARE_LAYOUT = { width: 360, height: 640 };
export const SHARE_PIXELS = { width: 1080, height: 1920 };

export type ShareImageRef = ComponentRef<typeof View>;
type ShareImageProps = { stats: RewindStats; ref?: Ref<ShareImageRef> };

const TICKET_INK = '#24170a';
const TICKET_PAPER = '#f4ecd8';
const TICKET_RED = '#c13b2b';
const STUB_W = 64;

/** Text set sideways inside a box, for the ticket stub and the J-card spine. */
function SidewaysText({
  width,
  height,
  text,
  color,
  fontSize,
}: {
  width: number;
  height: number;
  text: string;
  color: string;
  fontSize: number;
}) {
  // Lay the text out horizontally at the box's rotated size, then turn it.
  return (
    <View style={{ width, height }}>
      <Text
        style={{
          position: 'absolute',
          width: height,
          height: width,
          left: (width - height) / 2,
          top: (height - width) / 2,
          transform: [{ rotate: '-90deg' }],
          textAlign: 'center',
          lineHeight: width,
          fontFamily: DISPLAY_FONT,
          fontSize,
          letterSpacing: 2,
          color,
        }}
        numberOfLines={1}
      >
        {text}
      </Text>
    </View>
  );
}

/** A concert ticket stub: shows, tracks, artists and the top show. */
export function TicketStubImage({ stats, ref }: ShareImageProps) {
  const top = stats.topShows[0];
  const fine = top
    ? [
        `TOP SHOW ${formatShowDate(top.displayDate).toUpperCase()}`,
        top.venueName
          ? [top.venueName, top.venueLocation].filter(Boolean).join(', ').toUpperCase()
          : top.artistName.toUpperCase(),
      ].join(' · ')
    : `RELISTEN.NET`;
  const ticketH = 300;

  return (
    <View ref={ref} collapsable={false} style={styles.canvas}>
      <CardGradient
        size={SHARE_LAYOUT}
        kind="radial"
        stops={[
          [0, '#00beea'],
          [0.38, '#006f89'],
          [0.75, '#001d24'],
        ]}
      />
      <Text style={styles.kicker}>RELISTEN REWIND</Text>
      <Text style={styles.bigTitle}>MY {stats.year}</Text>

      <View style={[styles.ticket, { height: ticketH }]}>
        <View style={styles.ticketMain}>
          <View style={styles.ticketTop}>
            <Text style={styles.ticketTopText}>RELISTEN PRESENTS</Text>
            <Text style={styles.ticketTopText}>SEC {stats.year}</Text>
          </View>
          <Text style={styles.ticketTitle} numberOfLines={2}>
            A YEAR OF <Text style={{ color: TICKET_RED }}>LIVE</Text> MUSIC
          </Text>
          <View style={styles.ticketStats}>
            <TicketStat label="SHOWS" value={stats.totals.shows} />
            <TicketStat label="TRACKS" value={stats.totals.plays} />
            <TicketStat label="ARTISTS" value={stats.totals.artists} />
          </View>
          {top && (
            <View style={{ marginTop: 14 }}>
              <Text style={styles.ticketLabel}>MOST PLAYED</Text>
              <Text style={styles.ticketShow} numberOfLines={1}>
                {top.artistName}
              </Text>
            </View>
          )}
          <Text style={styles.ticketFine} numberOfLines={3}>
            {fine}
          </Text>
        </View>
        <Svg width={2} height={ticketH}>
          <Line
            x1={1}
            y1={0}
            x2={1}
            y2={ticketH}
            stroke={TICKET_INK}
            strokeWidth={2}
            strokeDasharray="6 5"
          />
        </Svg>
        <View style={styles.ticketStub}>
          <SidewaysText
            width={STUB_W}
            height={ticketH}
            text="ADMIT ONE"
            color={TICKET_PAPER}
            fontSize={30}
          />
        </View>
      </View>

      <Text style={styles.footer}>relisten.net</Text>
    </View>
  );
}

function TicketStat({ value, label }: { value: number; label: string }) {
  return (
    <View style={{ flex: 1 }}>
      <Text style={styles.ticketLabel}>{label}</Text>
      <Text style={styles.ticketStatValue} numberOfLines={1} adjustsFontSizeToFit>
        {formatCount(value)}
      </Text>
    </View>
  );
}

const JCARD_BG = '#0f3b47';
const JCARD_FG = '#f0fbff';
const JCARD_YELLOW = '#ffd23f';
const SPINE_W = 40;

/** A cassette with its J-card insert: top five artists and top five shows. */
export function CassetteInsertImage({ stats, ref }: ShareImageProps) {
  const jcardH = 270;
  const shortYear = String(stats.year % 100).padStart(2, '0');
  return (
    <View ref={ref} collapsable={false} style={styles.canvas}>
      <CardGradient
        size={SHARE_LAYOUT}
        kind="linear"
        stops={[
          [0, '#ff9a3c'],
          [1, '#e8590c'],
        ]}
      />
      <View style={{ alignItems: 'center' }}>
        <Cassette
          width={280}
          palette={CASSETTE_PALETTES.orange}
          title={`My ${stats.year} mixtape`}
          subtitle={`${formatCount(stats.totals.shows)} SHOWS · RELISTEN`}
        />
      </View>

      <View style={[styles.jcard, { height: jcardH }]}>
        <View style={styles.jcardSpine}>
          <SidewaysText
            width={SPINE_W}
            height={jcardH}
            text={`REWIND '${shortYear}`}
            color={JCARD_BG}
            fontSize={20}
          />
        </View>
        <View style={styles.jcardFace}>
          <Text style={styles.jcardTitle}>My {stats.year} mixtape</Text>
          <View style={styles.jcardSides}>
            <View style={{ flex: 1 }}>
              <Text style={styles.jcardSideLabel}>SIDE A · BANDS</Text>
              {stats.topArtists.map((artist) => (
                <Text key={artist.uuid} style={styles.jcardLine} numberOfLines={1}>
                  {artist.name}
                </Text>
              ))}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.jcardSideLabel}>SIDE B · SHOWS</Text>
              {stats.topShows.map((show) => (
                <Text key={show.uuid} style={styles.jcardLine} numberOfLines={1}>
                  {formatShortShowDate(show.displayDate)} {show.venueName ?? show.artistName}
                </Text>
              ))}
            </View>
          </View>
          <Text style={styles.jcardNr}>NR ☐ DOLBY B ☑ · RECORDED ON RELISTEN</Text>
        </View>
      </View>

      <Text style={styles.footer}>relisten.net</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  canvas: {
    width: SHARE_LAYOUT.width,
    height: SHARE_LAYOUT.height,
    paddingHorizontal: 22,
    justifyContent: 'center',
    overflow: 'hidden',
    backgroundColor: '#001d24',
  },
  kicker: {
    fontFamily: MONO_BOLD,
    fontSize: 12,
    letterSpacing: 3,
    color: '#a2eeff',
  },
  bigTitle: {
    fontFamily: DISPLAY_FONT,
    fontSize: 64,
    lineHeight: 70,
    color: '#e9fbff',
    marginBottom: 18,
  },
  ticket: {
    flexDirection: 'row',
    backgroundColor: TICKET_PAPER,
    borderRadius: 12,
    overflow: 'hidden',
  },
  ticketMain: {
    flex: 1,
    padding: 16,
  },
  ticketTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  ticketTopText: {
    fontFamily: MONO_BOLD,
    fontSize: 9,
    letterSpacing: 1,
    color: TICKET_INK,
  },
  ticketTitle: {
    fontFamily: DISPLAY_FONT,
    fontSize: 40,
    lineHeight: 44,
    color: TICKET_INK,
    marginTop: 10,
  },
  ticketStats: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
  },
  ticketLabel: {
    fontFamily: MONO_BOLD,
    fontSize: 9,
    letterSpacing: 1,
    color: TICKET_INK,
    opacity: 0.7,
  },
  ticketStatValue: {
    fontFamily: MONO_BOLD,
    fontSize: 24,
    color: TICKET_INK,
  },
  ticketShow: {
    fontFamily: DISPLAY_FONT,
    fontSize: 22,
    lineHeight: 26,
    color: TICKET_INK,
  },
  ticketFine: {
    marginTop: 'auto',
    fontFamily: MONO,
    fontSize: 9,
    lineHeight: 13,
    color: TICKET_INK,
    opacity: 0.75,
  },
  ticketStub: {
    width: STUB_W,
    backgroundColor: TICKET_RED,
  },
  jcard: {
    flexDirection: 'row',
    backgroundColor: JCARD_BG,
    borderRadius: 8,
    overflow: 'hidden',
    marginTop: 22,
  },
  jcardSpine: {
    width: SPINE_W,
    backgroundColor: JCARD_YELLOW,
  },
  jcardFace: {
    flex: 1,
    padding: 16,
  },
  jcardTitle: {
    fontFamily: HAND_FONT,
    fontSize: 28,
    color: JCARD_FG,
  },
  jcardSides: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 12,
  },
  jcardSideLabel: {
    fontFamily: MONO_BOLD,
    fontSize: 9,
    letterSpacing: 1,
    color: JCARD_YELLOW,
    marginBottom: 4,
  },
  jcardLine: {
    fontFamily: MONO,
    fontSize: 11,
    lineHeight: 17,
    color: JCARD_FG,
  },
  jcardNr: {
    marginTop: 'auto',
    fontFamily: MONO_BOLD,
    fontSize: 9,
    color: JCARD_FG,
    opacity: 0.7,
  },
  footer: {
    position: 'absolute',
    bottom: 24,
    left: 22,
    fontFamily: MONO_BOLD,
    fontSize: 11,
    letterSpacing: 1,
    color: '#ffffff',
    opacity: 0.8,
  },
});
