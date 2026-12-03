import { StyleSheet, Text, View } from 'react-native';
import type { RewindStats } from '@/relisten/rewind/compute_rewind';
import { CardGradient } from '@/relisten/rewind/graphics/charts';
import { Cassette, CASSETTE_PALETTES } from '@/relisten/rewind/graphics/cassette';
import { DISPLAY_FONT, LEAD_FONT, MONO, MONO_BOLD } from '@/relisten/rewind/graphics/fonts';
import { formatCount, formatShortShowDate } from '@/relisten/rewind/rewind_format';

const FG = '#fff6e8';
const ACCENT = '#ffd23f';

/**
 * The last card: the year on one screen, made to be shared. Totals across
 * the top, then the top five artists, songs, shows, long jams (tracks over
 * 15 minutes) and venues, each with its play count.
 * Lists the listener doesn't have (no matched songs, no long tracks) drop
 * out, and the grid closes up.
 */
export function SummaryCard({ stats }: { stats: RewindStats }) {
  const hours = Math.round(stats.totals.estimatedSeconds / 3600);
  // Each row is one line: the thing, then how many times it was played.
  const lists: {
    title: string;
    wide?: boolean;
    rows: { key: string; label: string; plays: number }[];
  }[] = [
    {
      title: 'Top artists',
      rows: stats.topArtists.slice(0, 5).map((artist) => ({
        key: artist.uuid,
        label: artist.name,
        plays: artist.plays,
      })),
    },
    {
      title: 'Top songs',
      rows: stats.setlist.songs.slice(0, 5).map((song) => ({
        key: song.id,
        label: song.name,
        plays: song.plays,
      })),
    },
    {
      title: 'Top shows',
      rows: stats.topShows.slice(0, 5).map((show) => ({
        key: show.uuid,
        label: `${formatShortShowDate(show.displayDate)} ${show.venueName ?? show.artistName}`,
        plays: show.plays,
      })),
    },
    {
      title: 'Top jams',
      rows: (stats.jam?.topLongTracks ?? []).slice(0, 5).map((track) => ({
        key: track.uuid,
        label: `${track.title} ${formatShortShowDate(track.displayDate)}`,
        plays: track.plays,
      })),
    },
    {
      title: 'Top venues',
      wide: true,
      rows: stats.venues.top.slice(0, 5).map((venue) => ({
        key: venue.key,
        label: venue.location ? `${venue.name}, ${venue.location}` : venue.name,
        plays: venue.plays,
      })),
    },
  ].filter((list) => list.rows.length > 0);

  return (
    <View style={styles.root}>
      <View style={StyleSheet.absoluteFill}>
        <CardGradient
          kind="linear"
          angle="diagonal"
          stops={[
            [0, '#3b0a3f'],
            [0.55, '#12122a'],
            [1, '#003b4a'],
          ]}
        />
      </View>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={styles.kicker}>RELISTEN REWIND</Text>
          <Text style={styles.title}>My {stats.year}</Text>
        </View>
        <Cassette width={104} palette={CASSETTE_PALETTES.cover} title={`Rewind ${stats.year}`} />
      </View>

      <View style={styles.totals}>
        <Total value={stats.totals.shows} label="shows" />
        <Total value={stats.totals.plays} label="tracks" />
        <Total value={hours} label="hours" />
        <Total value={stats.totals.artists} label="artists" />
      </View>

      <View style={styles.grid}>
        {lists.map((list) => (
          <View key={list.title} style={[styles.list, list.wide && styles.wideList]}>
            <Text style={styles.listTitle}>{list.title.toUpperCase()}</Text>
            {list.rows.map((row, index) => (
              <View key={row.key} style={styles.row}>
                <Text style={styles.rank}>{index + 1}</Text>
                <Text style={styles.label} numberOfLines={1}>
                  {row.label}
                </Text>
                <Text style={styles.plays}>×{row.plays}</Text>
              </View>
            ))}
          </View>
        ))}
      </View>

      <Text style={styles.footer}>relisten.net</Text>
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
    paddingHorizontal: 22,
    paddingTop: 100,
    paddingBottom: 40,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 12,
  },
  kicker: {
    fontFamily: MONO_BOLD,
    fontSize: 11,
    letterSpacing: 2.5,
    color: ACCENT,
  },
  title: {
    fontFamily: DISPLAY_FONT,
    fontSize: 56,
    lineHeight: 62,
    color: FG,
    textTransform: 'uppercase',
  },
  totals: {
    flexDirection: 'row',
    marginTop: 14,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: 'rgba(255,246,232,0.25)',
    paddingVertical: 10,
  },
  total: {
    flex: 1,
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
    columnGap: 18,
    rowGap: 16,
    marginTop: 16,
  },
  list: {
    width: '46%',
    flexGrow: 1,
  },
  wideList: {
    width: '100%',
  },
  listTitle: {
    fontFamily: MONO_BOLD,
    fontSize: 10,
    letterSpacing: 1.5,
    color: ACCENT,
    marginBottom: 5,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 7,
    height: 21,
  },
  rank: {
    fontFamily: MONO_BOLD,
    fontSize: 11,
    color: ACCENT,
    width: 9,
  },
  label: {
    flex: 1,
    fontFamily: LEAD_FONT,
    fontSize: 15,
    color: FG,
  },
  plays: {
    fontFamily: MONO,
    fontSize: 10,
    color: FG,
    opacity: 0.6,
  },
  footer: {
    marginTop: 'auto',
    fontFamily: MONO_BOLD,
    fontSize: 11,
    letterSpacing: 1.5,
    color: FG,
    opacity: 0.7,
  },
});
