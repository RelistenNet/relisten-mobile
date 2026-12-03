import { Image, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import RelistenWhite from '@/assets/relisten_white.png';
import { RelistenBlue } from '@/relisten/relisten_blue';
import type { RewindStats } from '@/relisten/rewind/compute_rewind';
import { CardGradient } from '@/relisten/rewind/graphics/charts';
import { Cassette, CASSETTE_PALETTES } from '@/relisten/rewind/graphics/cassette';
import { DISPLAY_FONT, LEAD_FONT, MONO, MONO_BOLD } from '@/relisten/rewind/graphics/fonts';
import { formatCount, formatDuration, formatShortShowDate } from '@/relisten/rewind/rewind_format';

const FG = '#ffffff';
const ACCENT = RelistenBlue[300];
const LOGO_ASPECT = 285 / 80;
// The logo's letters fill its top 68%; the R's swoosh hangs below. The title
// is sized so its capitals match the letters and nudged up so their tops and
// baselines line up (measured on device: Archivo's caps sit about a tenth of
// the font size below the top of the line box).
const LOGO_HEIGHT = 38;
const TITLE_SIZE = 38;

interface SummaryRow {
  key: string;
  primary: string;
  secondary?: string;
  plays: number;
}

/**
 * The last card: the year on one screen, made to be shared, in Relisten's
 * blues with its logo. Totals across the top, then the top artists, songs,
 * shows, jams (tracks over 15 minutes) and venues, each row with a second
 * line saying who, when or where. Phones too short for five rows a list get
 * three, so nothing is cut off. Lists the listener has nothing for drop out;
 * an odd count leaves a slot, which holds the cassette and the site address.
 */
export function SummaryCard({ stats }: { stats: RewindStats }) {
  const { height } = useWindowDimensions();
  const perList = height >= 800 ? 5 : 3;
  const hours = Math.round(stats.totals.estimatedSeconds / 3600);

  const lists: { title: string; rows: SummaryRow[] }[] = [
    {
      title: 'Top artists',
      rows: stats.topArtists.slice(0, perList).map((artist) => ({
        key: artist.uuid,
        primary: artist.name,
        secondary: `${formatCount(artist.shows)} ${artist.shows === 1 ? 'show' : 'shows'}`,
        plays: artist.plays,
      })),
    },
    {
      title: 'Top songs',
      rows: stats.setlist.songs.slice(0, perList).map((song) => ({
        key: song.id,
        primary: song.name,
        secondary: song.artistName,
        plays: song.plays,
      })),
    },
    {
      title: 'Top shows',
      rows: stats.topShows.slice(0, perList).map((show) => ({
        key: show.uuid,
        primary: `${formatShortShowDate(show.displayDate)} ${show.venueName ?? ''}`.trim(),
        secondary: [show.artistName, show.venueLocation].filter(Boolean).join(' · '),
        plays: show.plays,
      })),
    },
    {
      title: 'Top jams',
      rows: (stats.jam?.topLongTracks ?? []).slice(0, perList).map((track) => ({
        key: track.uuid,
        primary: track.title,
        secondary: `${formatShortShowDate(track.displayDate)} · ${formatDuration(track.seconds)}`,
        plays: track.plays,
      })),
    },
    {
      title: 'Top venues',
      rows: stats.venues.top.slice(0, perList).map((venue) => ({
        key: venue.key,
        primary: venue.name,
        secondary: venue.location,
        plays: venue.plays,
      })),
    },
  ].filter((list) => list.rows.length > 0);

  return (
    <View style={styles.root}>
      <View style={StyleSheet.absoluteFill}>
        <CardGradient
          kind="radial"
          center={{ x: 0.85, y: 0.05 }}
          radius={{ x: 1.3, y: 0.9 }}
          stops={[
            [0, RelistenBlue[700]],
            [0.45, RelistenBlue[800]],
            [1, RelistenBlue[950]],
          ]}
        />
      </View>

      <View style={styles.header}>
        <Image
          source={RelistenWhite}
          style={styles.logo}
          resizeMode="contain"
          accessibilityLabel="Relisten"
        />
        <Text style={styles.title} numberOfLines={1}>
          Rewind <Text style={{ color: ACCENT }}>{stats.year}</Text>
        </Text>
      </View>

      <View style={styles.totals}>
        <Total value={stats.totals.shows} label="shows" />
        <Total value={stats.totals.plays} label="tracks" />
        <Total value={hours} label="hours" />
        <Total value={stats.totals.artists} label="artists" />
      </View>

      <View style={styles.grid}>
        {lists.map((list) => (
          <View key={list.title} style={styles.list}>
            <Text style={styles.listTitle}>{list.title.toUpperCase()}</Text>
            {list.rows.map((row, index) => (
              <View key={row.key} style={styles.row}>
                <Text style={styles.rank}>{index + 1}</Text>
                <View style={{ flex: 1 }}>
                  <View style={styles.primaryLine}>
                    <Text style={styles.primary} numberOfLines={1}>
                      {row.primary}
                    </Text>
                    <Text style={styles.plays}>×{row.plays}</Text>
                  </View>
                  {row.secondary ? (
                    <Text style={styles.secondary} numberOfLines={1}>
                      {row.secondary}
                    </Text>
                  ) : null}
                </View>
              </View>
            ))}
          </View>
        ))}
        {lists.length % 2 === 1 && (
          <View style={[styles.list, styles.brandTile]}>
            <Cassette
              width={132}
              palette={CASSETTE_PALETTES.cover}
              title={`Rewind ${stats.year}`}
            />
            <Text style={styles.brandUrl}>relisten.net</Text>
          </View>
        )}
      </View>
    </View>
  );
}

function Total({ value, label }: { value: number; label: string }) {
  return (
    <View style={styles.total}>
      <Text style={styles.totalValue} numberOfLines={1} adjustsFontSizeToFit>
        {formatCount(value)}
      </Text>
      <Text style={styles.totalLabel}>{label.toUpperCase()}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    paddingHorizontal: 20,
    // Clear of the story's share and close buttons, which aren't captured.
    paddingTop: 124,
    paddingBottom: 28,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  logo: {
    height: LOGO_HEIGHT,
    width: LOGO_HEIGHT * LOGO_ASPECT,
  },
  title: {
    flex: 1,
    fontFamily: DISPLAY_FONT,
    fontSize: TITLE_SIZE,
    lineHeight: TITLE_SIZE,
    marginTop: -Math.round(TITLE_SIZE * 0.1),
    color: FG,
    textTransform: 'uppercase',
    textAlign: 'right',
  },
  totals: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
  },
  total: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: 'rgba(60,219,255,0.12)',
  },
  totalValue: {
    fontFamily: DISPLAY_FONT,
    fontSize: 30,
    lineHeight: 36,
    color: FG,
  },
  totalLabel: {
    fontFamily: MONO_BOLD,
    fontSize: 9,
    letterSpacing: 1.5,
    color: ACCENT,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: 16,
    rowGap: 14,
    marginTop: 16,
  },
  list: {
    width: '46%',
    flexGrow: 1,
  },
  listTitle: {
    fontFamily: MONO_BOLD,
    fontSize: 10,
    letterSpacing: 1.5,
    color: ACCENT,
    marginBottom: 4,
  },
  row: {
    flexDirection: 'row',
    gap: 7,
    height: 30,
  },
  rank: {
    fontFamily: MONO_BOLD,
    fontSize: 11,
    lineHeight: 17,
    color: ACCENT,
    width: 9,
  },
  primaryLine: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 4,
  },
  primary: {
    flex: 1,
    fontFamily: LEAD_FONT,
    fontSize: 14,
    lineHeight: 17,
    color: FG,
  },
  plays: {
    fontFamily: MONO,
    fontSize: 9.5,
    color: FG,
    opacity: 0.55,
  },
  secondary: {
    fontFamily: MONO,
    fontSize: 9.5,
    lineHeight: 12,
    color: FG,
    opacity: 0.6,
  },
  brandTile: {
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
    borderRadius: 14,
    backgroundColor: 'rgba(60,219,255,0.1)',
  },
  brandUrl: {
    fontFamily: MONO_BOLD,
    fontSize: 12,
    letterSpacing: 1.5,
    color: FG,
  },
});
