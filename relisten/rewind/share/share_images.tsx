import type { ComponentRef, Ref } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { RewindStats } from '@/relisten/rewind/compute_rewind';
import { MONO } from '@/relisten/rewind/cards/card_kit';
import { formatCount, formatShowDate } from '@/relisten/rewind/rewind_format';

/**
 * Share images are laid out at 360 × 640 points and captured at 1080 × 1920
 * pixels, the size Instagram and Messages stories expect.
 */
export const SHARE_LAYOUT = { width: 360, height: 640 };
export const SHARE_PIXELS = { width: 1080, height: 1920 };

export type ShareImageRef = ComponentRef<typeof View>;
type ShareImageProps = { stats: RewindStats; ref?: Ref<ShareImageRef> };

/** A concert ticket stub: shows, plays, artists and the top show. */
export function TicketStubImage({ stats, ref }: ShareImageProps) {
  const top = stats.topShows[0];
  return (
    <View ref={ref} collapsable={false} style={[styles.canvas, { backgroundColor: '#003b4a' }]}>
      <View style={styles.ticket}>
        <View style={styles.ticketHeader}>
          <Text style={styles.ticketBrand}>RELISTEN</Text>
          <Text style={styles.ticketAdmit}>ADMIT ONE · {stats.year}</Text>
        </View>
        <Text style={styles.ticketTitle}>Rewind</Text>
        <View style={styles.ticketStats}>
          <TicketStat value={stats.totals.shows} label="shows" />
          <TicketStat value={stats.totals.plays} label="tracks" />
          <TicketStat value={stats.totals.artists} label="artists" />
        </View>
        <View style={styles.perforation} />
        {top && (
          <View>
            <Text style={styles.ticketLabel}>MOST PLAYED SHOW</Text>
            <Text style={styles.ticketShow} numberOfLines={2}>
              {top.artistName}
            </Text>
            <Text style={styles.ticketShowDetail} numberOfLines={2}>
              {top.venueName
                ? `${top.venueName} · ${formatShowDate(top.displayDate)}`
                : formatShowDate(top.displayDate)}
            </Text>
          </View>
        )}
        <Text style={styles.ticketFooter}>relisten.net</Text>
      </View>
    </View>
  );
}

function TicketStat({ value, label }: { value: number; label: string }) {
  return (
    <View style={styles.ticketStat}>
      <Text style={styles.ticketStatValue} numberOfLines={1} adjustsFontSizeToFit>
        {formatCount(value)}
      </Text>
      <Text style={styles.ticketStatLabel}>{label}</Text>
    </View>
  );
}

/** A cassette J-card insert: top five artists and top five shows. */
export function CassetteInsertImage({ stats, ref }: ShareImageProps) {
  return (
    <View ref={ref} collapsable={false} style={[styles.canvas, { backgroundColor: '#ff7a1a' }]}>
      <View style={styles.jcard}>
        <View style={styles.jcardSpine}>
          <Text style={styles.jcardSpineText}>RELISTEN REWIND {stats.year}</Text>
        </View>
        <Text style={styles.jcardHeading}>Side A · Artists</Text>
        {stats.topArtists.map((artist, index) => (
          <Text key={artist.uuid} style={styles.jcardLine} numberOfLines={2}>
            {index + 1}. {artist.name}
          </Text>
        ))}
        <Text style={[styles.jcardHeading, { marginTop: 18 }]}>Side B · Shows</Text>
        {stats.topShows.map((show, index) => (
          <Text key={show.uuid} style={styles.jcardLine} numberOfLines={2}>
            {index + 1}. {show.artistName}, {formatShowDate(show.displayDate)}
          </Text>
        ))}
        <Text style={styles.ticketFooterDark}>relisten.net</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  canvas: {
    width: SHARE_LAYOUT.width,
    height: SHARE_LAYOUT.height,
    padding: 28,
    justifyContent: 'center',
  },
  ticket: {
    backgroundColor: '#f4efe1',
    borderRadius: 14,
    padding: 22,
    minHeight: 440,
  },
  ticketHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  ticketBrand: {
    fontFamily: MONO,
    fontSize: 12,
    letterSpacing: 2,
    color: '#007a96',
    fontWeight: '700',
  },
  ticketAdmit: {
    fontFamily: MONO,
    fontSize: 12,
    letterSpacing: 1,
    color: '#5c5442',
  },
  ticketTitle: {
    fontSize: 58,
    fontWeight: '900',
    letterSpacing: -2,
    color: '#0c1d22',
    marginTop: 10,
  },
  ticketStats: {
    flexDirection: 'row',
    marginTop: 14,
    gap: 10,
  },
  ticketStat: {
    flex: 1,
  },
  ticketStatValue: {
    fontSize: 32,
    fontWeight: '900',
    color: '#0c1d22',
  },
  ticketStatLabel: {
    fontFamily: MONO,
    fontSize: 11,
    color: '#5c5442',
    textTransform: 'uppercase',
  },
  perforation: {
    borderTopWidth: 2,
    borderStyle: 'dashed',
    borderColor: '#b9b09a',
    marginVertical: 22,
  },
  ticketLabel: {
    fontFamily: MONO,
    fontSize: 11,
    letterSpacing: 1.5,
    color: '#5c5442',
  },
  ticketShow: {
    fontSize: 24,
    fontWeight: '800',
    color: '#0c1d22',
    marginTop: 6,
  },
  ticketShowDetail: {
    fontSize: 15,
    color: '#3d3a30',
    marginTop: 4,
  },
  ticketFooter: {
    fontFamily: MONO,
    fontSize: 11,
    color: '#007a96',
    marginTop: 'auto',
    paddingTop: 18,
  },
  jcard: {
    backgroundColor: '#fff7ea',
    borderRadius: 6,
    padding: 22,
    paddingTop: 54,
    minHeight: 500,
  },
  jcardSpine: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 36,
    backgroundColor: '#1d0c00',
    borderTopLeftRadius: 6,
    borderTopRightRadius: 6,
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  jcardSpineText: {
    fontFamily: MONO,
    fontSize: 12,
    letterSpacing: 2,
    color: '#ffb27a',
  },
  jcardHeading: {
    fontFamily: MONO,
    fontSize: 12,
    letterSpacing: 1.5,
    textTransform: 'uppercase',
    color: '#b3322d',
    marginBottom: 6,
  },
  jcardLine: {
    fontSize: 17,
    fontWeight: '600',
    color: '#1d0c00',
    lineHeight: 24,
  },
  ticketFooterDark: {
    fontFamily: MONO,
    fontSize: 11,
    color: '#8a4a12',
    marginTop: 'auto',
    paddingTop: 18,
  },
});
