import { Image, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SHARE_FRAME, useCardSurface } from '@/relisten/rewind/cards/card_kit';
import RelistenWhite from '@/assets/relisten_white.png';
import { RelistenBlue } from '@/relisten/relisten_blue';
import type { RewindStats } from '@/relisten/rewind/compute_rewind';
import { CardGradient } from '@/relisten/rewind/graphics/charts';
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

/** Rows are fixed heights so the card can tell whether five a list fit. */
const STACKED_ROW = 29;
const INLINE_ROW = 20;
const LIST_TITLE = 14;
const LIST_GAP = 12;
/** Header row, totals and the space under them. */
const HEADER_BLOCK = 120;

/** Clear of the story's share and close buttons on screen, which aren't captured. */
const SCREEN_PADDING = { top: 124, bottom: 28 };

/**
 * The last card: the year on one screen, made to be shared, in Relisten's
 * blues with its logo. Totals across the top; top artists and songs, then
 * venues and jams, in two columns with a second line saying who, when or
 * where; then top shows across the full width, one line each. A list shows
 * five rows when the card has room for five in every list, otherwise three,
 * so nothing is cut off. Lists the listener has nothing for drop out.
 */
export function SummaryCard({ stats }: { stats: RewindStats }) {
  const surface = useCardSurface();
  const window = useWindowDimensions();
  const height = surface.kind === 'share' ? SHARE_FRAME.height : window.height;
  const padding =
    surface.kind === 'share'
      ? { top: surface.insetTop, bottom: surface.insetBottom }
      : SCREEN_PADDING;
  const perList = summaryHeight(5) <= height - padding.top - padding.bottom ? 5 : 3;
  const hours = Math.round(stats.totals.estimatedSeconds / 3600);

  const columns: SummaryList[] = [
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
      title: 'Top venues',
      rows: stats.venues.top.slice(0, perList).map((venue) => ({
        key: venue.key,
        primary: venue.name,
        secondary: venue.location,
        plays: venue.plays,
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
  ].filter((list) => list.rows.length > 0);

  const shows: SummaryList = {
    title: 'Top shows',
    rows: stats.topShows.slice(0, perList).map((show) => ({
      key: show.uuid,
      primary: `${formatShortShowDate(show.displayDate)} ${show.venueName ?? ''}`.trim(),
      secondary: [show.artistName, show.venueLocation].filter(Boolean).join(' · '),
      plays: show.plays,
    })),
  };

  return (
    <View style={[styles.root, { paddingTop: padding.top, paddingBottom: padding.bottom }]}>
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
        {columns.map((list) => (
          <View key={list.title} style={styles.column}>
            <ListTitle title={list.title} />
            {list.rows.map((row, index) => (
              <StackedRow key={row.key} row={row} rank={index + 1} />
            ))}
          </View>
        ))}
        {shows.rows.length > 0 && (
          <View style={styles.fullWidth}>
            <ListTitle title={shows.title} />
            {shows.rows.map((row, index) => (
              <InlineRow key={row.key} row={row} rank={index + 1} />
            ))}
          </View>
        )}
      </View>
    </View>
  );
}

interface SummaryList {
  title: string;
  rows: SummaryRow[];
}

/** The card's content height with `rows` per list: two column rows, then shows. */
function summaryHeight(rows: number) {
  const column = LIST_TITLE + rows * STACKED_ROW;
  const shows = LIST_TITLE + rows * INLINE_ROW;
  return HEADER_BLOCK + column * 2 + shows + LIST_GAP * 2;
}

function ListTitle({ title }: { title: string }) {
  return <Text style={styles.listTitle}>{title.toUpperCase()}</Text>;
}

/** Two lines: the name and plays, then who, when or where. */
function StackedRow({ row, rank }: { row: SummaryRow; rank: number }) {
  return (
    <View style={[styles.row, { height: STACKED_ROW }]}>
      <Text style={styles.rank}>{rank}</Text>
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
  );
}

/** One line across the full width: the name, then who and where, then plays. */
function InlineRow({ row, rank }: { row: SummaryRow; rank: number }) {
  return (
    <View style={[styles.row, styles.inlineRow, { height: INLINE_ROW }]}>
      <Text style={styles.rank}>{rank}</Text>
      <Text style={styles.inlineText} numberOfLines={1}>
        <Text style={styles.primary}>{row.primary}</Text>
        {row.secondary ? <Text style={styles.secondary}>{`  ${row.secondary}`}</Text> : null}
      </Text>
      <Text style={styles.plays}>×{row.plays}</Text>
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
    paddingVertical: 6,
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
    rowGap: LIST_GAP,
    marginTop: 12,
  },
  column: {
    width: '46%',
    flexGrow: 1,
  },
  fullWidth: {
    width: '100%',
  },
  listTitle: {
    fontFamily: MONO_BOLD,
    fontSize: 10,
    letterSpacing: 1.5,
    color: ACCENT,
    height: LIST_TITLE,
  },
  row: {
    flexDirection: 'row',
    gap: 7,
  },
  inlineRow: {
    alignItems: 'baseline',
  },
  inlineText: {
    flex: 1,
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
});
