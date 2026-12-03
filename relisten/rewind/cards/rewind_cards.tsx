import { StyleSheet, Text, View } from 'react-native';
import Svg, { Line } from 'react-native-svg';
import type { PersonaTrait, RewindStats } from '@/relisten/rewind/compute_rewind';
import { parseRecordingDate } from '@/relisten/rewind/compute_rewind';
import type { RewindCardKind } from '@/relisten/rewind/rewind_deck';
import {
  formatAboutHours,
  formatCount,
  formatDuration,
  formatHour,
  formatShortShowDate,
  formatShowDate,
  plural,
  WEEKDAYS,
} from '@/relisten/rewind/rewind_format';
import {
  Body,
  CardFrame,
  DashedRule,
  Display,
  Eyebrow,
  Footnote,
  Lead,
  Strong,
  useCardContentWidth,
} from '@/relisten/rewind/cards/card_kit';
import { Cassette, CASSETTE_PALETTES } from '@/relisten/rewind/graphics/cassette';
import {
  AnniversaryCalendar,
  CardGradient,
  CassetteShelf,
  HourClock,
  JamRing,
  VersionBars,
  WeekdayBars,
  YearHistogram,
} from '@/relisten/rewind/graphics/charts';
import { HAND_FONT, MONO, MONO_BOLD, SCRIPT_FONT } from '@/relisten/rewind/graphics/fonts';

/** Below this share of normalized plays, the song cards say how much matched. */
const COVERAGE_NOTE_BELOW = 0.98;

/** Cards with a light background, which need dark story chrome. */
export const LIGHT_CARDS = new Set<RewindCardKind>([
  'setlist',
  'version_hunter',
  'anniversaries',
  'persona',
]);

export function RewindCard({ kind, stats }: { kind: RewindCardKind; stats: RewindStats }) {
  switch (kind) {
    case 'cover':
      return <CoverCard stats={stats} />;
    case 'tapes':
      return <TapesCard stats={stats} />;
    case 'time_machine':
      return <TimeMachineCard stats={stats} />;
    case 'home_venue':
      return <HomeVenueCard stats={stats} />;
    case 'setlist':
      return <SetlistCard stats={stats} />;
    case 'version_hunter':
      return <VersionHunterCard stats={stats} />;
    case 'jam':
      return <JamCard stats={stats} />;
    case 'soundboards':
      return <SoundboardsCard stats={stats} />;
    case 'clock':
      return <ClockCard stats={stats} />;
    case 'anniversaries':
      return <AnniversariesCard stats={stats} />;
    case 'persona':
      return <PersonaCard stats={stats} />;
    case 'share':
      return null;
  }
}

function CoverCard({ stats }: { stats: RewindStats }) {
  const width = useCardContentWidth();
  const fg = '#e9fbff';
  return (
    <CardFrame
      background="#001d24"
      backdrop={
        <CardGradient
          kind="radial"
          stops={[
            [0, '#00beea'],
            [0.38, '#006f89'],
            [0.75, '#001d24'],
          ]}
        />
      }
    >
      <View style={{ alignItems: 'center', marginTop: 8 }}>
        <Cassette
          width={width * 0.86}
          palette={CASSETTE_PALETTES.cover}
          spinning
          title={`${stats.year} on Relisten`}
          subtitle={`${formatCount(stats.totals.shows)} SHOWS · ${formatCount(stats.totals.artists)} ARTISTS`}
        />
      </View>
      <Text style={[cardStyles.coverSmall, { color: fg }]}>Press play on your</Text>
      <Display color={fg} size={64}>
        {stats.year} on Relisten
      </Display>
      <View style={cardStyles.tapeLabel}>
        <Text style={cardStyles.tapeLabelText}>Side A: the year you kept rewinding</Text>
        <Text style={cardStyles.tapeLabelSub}>
          {formatCount(stats.totals.plays)} TRACKS ·{' '}
          {formatAboutHours(stats.totals.estimatedSeconds).toUpperCase()}
        </Text>
      </View>
      <Footnote color={fg}>Tap to start ▸</Footnote>
    </CardFrame>
  );
}

function TapesCard({ stats }: { stats: RewindStats }) {
  const width = useCardContentWidth();
  const ink = '#1d0c00';
  const digits = String(stats.totals.shows).padStart(4, '0').split('');
  const shown = Math.min(stats.totals.shows, 72);
  // A C-90 in its case is about 17 mm thick.
  const stackFeet = (stats.totals.shows * 17) / 304.8;
  return (
    <CardFrame background="#ff7a1a">
      <Eyebrow color={ink}>Tape counter</Eyebrow>
      <View style={cardStyles.counter} accessibilityLabel={`${stats.totals.shows} shows`}>
        {digits.map((digit, index) => (
          <View key={index} style={cardStyles.counterDigit}>
            <View style={cardStyles.counterSheen} />
            <Text style={cardStyles.counterText}>{digit}</Text>
          </View>
        ))}
      </View>
      <Display color={ink} size={28}>
        shows on tape
      </Display>
      <View style={{ marginTop: 20 }}>
        <CassetteShelf width={width} count={shown} shell={ink} window="#ff7a1a" />
      </View>
      {stats.totals.shows > shown && (
        <Text style={[cardStyles.monoSmall, { color: ink, marginTop: 6 }]}>
          + {formatCount(stats.totals.shows - shown)} more on the shelf
        </Text>
      )}
      <Body color={ink} style={{ fontWeight: '600' }}>
        One cassette for every show you put on.{' '}
        {stackFeet >= 1
          ? `Stacked in their cases, they'd stand ${stackFeet.toFixed(stackFeet < 10 ? 1 : 0)} feet tall.`
          : 'A short stack, for now.'}
      </Body>
      <Footnote color={ink}>
        {formatCount(stats.totals.plays)} tracks · {formatCount(stats.totals.shows)} shows ·{' '}
        {plural(stats.totals.artists, 'artist')}
      </Footnote>
    </CardFrame>
  );
}

function TimeMachineCard({ stats }: { stats: RewindStats }) {
  const width = useCardContentWidth();
  const fg = '#f6f1ff';
  const { byYear, peakYear, averageAgeYears, oldest } = stats.timeMachine;
  return (
    <CardFrame background="#12122a">
      <Eyebrow color="#a99ccc">Time machine</Eyebrow>
      <Lead color={fg}>You lived in {stats.year}. You listened in</Lead>
      <Display color="#ffd23f" size={112} lines={1} style={{ marginTop: 6 }}>
        {peakYear}
      </Display>
      <View style={{ marginTop: 18 }}>
        <YearHistogram
          width={width}
          height={150}
          years={byYear}
          peakYear={peakYear}
          barColor="#5c5ca8"
          peakColor="#ffd23f"
          labelColor={fg}
        />
      </View>
      {averageAgeYears !== undefined && (
        <Body color={fg}>
          The average tape you played was <Strong>{Math.round(averageAgeYears)} years old</Strong>.
          {oldest
            ? ` Oldest: ${formatShowDate(oldest.displayDate)}, ${oldest.artistName}${oldest.venueName ? `, ${oldest.venueName}` : ''}.`
            : ''}
        </Body>
      )}
    </CardFrame>
  );
}

function HomeVenueCard({ stats }: { stats: RewindStats }) {
  const fg = '#e6fff4';
  const mint = '#7dffc2';
  const [home] = stats.venues.top;
  return (
    <CardFrame background="#0d2b22">
      <Eyebrow color="#8fc7ae">On the road</Eyebrow>
      <Lead color={fg}>Your home venue</Lead>
      <Display color={mint} size={58} style={{ marginTop: 14 }}>
        {home.name}
      </Display>
      <Body color={fg} style={{ marginTop: 6, opacity: 0.85 }}>
        {plural(home.plays, 'track')} across {plural(home.shows, 'show')}
      </Body>
      <View style={{ marginTop: 26 }}>
        {stats.venues.top.map((venue, index) => (
          <View key={venue.key}>
            <View style={cardStyles.venueRow}>
              <Text
                style={[cardStyles.venueText, { color: index === 0 ? mint : fg }]}
                numberOfLines={1}
              >
                {index + 1} · {venue.name}
              </Text>
              <Text style={[cardStyles.venueText, { color: index === 0 ? mint : fg }]}>
                {formatCount(venue.plays)}
              </Text>
            </View>
            <DashedRule color="rgba(230,255,244,0.3)" />
          </View>
        ))}
      </View>
      <Footnote color={fg}>{plural(stats.venues.knownCount, 'venue')} this year</Footnote>
    </CardFrame>
  );
}

const RULE = 30;
const RULE_TOP = 96;

/** Ruled notebook paper with a red margin line. */
function NotebookPaper() {
  return (
    <Svg style={StyleSheet.absoluteFill} width="100%" height="100%">
      {Array.from({ length: 60 }, (_, index) => (
        <Line
          key={index}
          x1="0"
          x2="100%"
          y1={RULE_TOP + index * RULE}
          y2={RULE_TOP + index * RULE}
          stroke="#c8dbe8"
          strokeWidth={1}
        />
      ))}
      <Line x1={34} x2={34} y1="0" y2="100%" stroke="#f0a3a3" strokeWidth={2} />
    </Svg>
  );
}

function SetlistCard({ stats }: { stats: RewindStats }) {
  const ink = '#16233a';
  const red = '#c13b2b';
  const { songs, segue, coverage } = stats.setlist;
  const sets = [
    { label: 'Set I', songs: songs.slice(0, 3) },
    { label: 'Set II', songs: songs.slice(3, 7) },
    { label: 'E:', songs: songs.slice(7, 8) },
  ];
  const segueKey = segue ? `${segue.from}>${segue.to}` : undefined;
  const segueInList = sets.some((set) =>
    set.songs.some((song, index) => {
      const next = set.songs[index + 1];
      return next !== undefined && segueKey === `${song.name}>${next.name}`;
    })
  );
  return (
    <CardFrame
      background="#f7f5ee"
      backdrop={<NotebookPaper />}
      // Every row is one rule tall and starts on a rule, so the writing sits on the lines.
      style={{ paddingLeft: 48, justifyContent: 'flex-start', paddingTop: RULE_TOP + RULE * 3 }}
    >
      <Text style={[cardStyles.setlistTitle, { color: ink }]}>Your {stats.year} setlist</Text>
      <Text style={[cardStyles.monoSmall, { color: ink, opacity: 0.6, lineHeight: RULE }]}>
        TOP SONGS, IN THE ORDER YOU&apos;D PLAY THEM
      </Text>
      {sets.map((set) =>
        set.songs.length === 0 ? null : (
          <View key={set.label}>
            <Text style={[cardStyles.setLabel, { color: red }]}>{set.label}</Text>
            {set.songs.map((song, index) => {
              const next = set.songs[index + 1];
              const segues = next !== undefined && segueKey === `${song.name}>${next.name}`;
              return (
                <Text key={song.id} style={[cardStyles.setSong, { color: ink }]} numberOfLines={1}>
                  {song.name}
                  {segues ? <Text style={{ color: red }}> &gt;</Text> : null}
                  <Text style={cardStyles.setCount}> ×{song.plays}</Text>
                </Text>
              );
            })}
          </View>
        )
      )}
      {segue && !segueInList && (
        <Text style={[cardStyles.setSong, { color: ink, fontSize: 19 }]} numberOfLines={2}>
          Favorite segue: {segue.from} <Text style={{ color: red }}>&gt;</Text> {segue.to}
        </Text>
      )}
      <CoverageNote coverage={coverage} color={ink} />
    </CardFrame>
  );
}

function CoverageNote({ coverage, color }: { coverage: number; color: string }) {
  if (coverage >= COVERAGE_NOTE_BELOW) {
    return null;
  }
  return (
    <Footnote color={color}>Songs matched for {Math.round(coverage * 100)}% of your plays</Footnote>
  );
}

function VersionHunterCard({ stats }: { stats: RewindStats }) {
  const hunter = stats.versionHunter!;
  const ink = '#2a1e0b';
  const years = hunter.topShows
    .map((show) => parseRecordingDate(show.displayDate).year)
    .filter((year): year is number => year !== undefined);
  const rows = hunter.topShows.map((show) => ({
    key: show.uuid,
    label: `${formatShortShowDate(show.displayDate)} ${show.venueName ?? show.artistName}`,
    plays: show.plays,
  }));
  return (
    <CardFrame background="#f1e6c8">
      <Eyebrow color={ink}>Version hunter</Eyebrow>
      <Display color={ink} size={52} lines={3}>
        {hunter.showCount} different {hunter.songName}s
      </Display>
      <Body color={ink} style={{ fontWeight: '600' }}>
        Same song, {hunter.showCount} nights
        {years.length > 1 ? `, ${Math.min(...years)} to ${Math.max(...years)}` : ''}. You kept
        coming back to these:
      </Body>
      <View style={{ marginTop: 18 }}>
        <VersionBars rows={rows} barColor="#c13b2b" textColor={ink} />
        {hunter.moreShows > 0 && (
          <Text style={[cardStyles.monoSmall, { color: ink, marginTop: 10 }]}>
            + {formatCount(hunter.moreShows)} more
          </Text>
        )}
      </View>
      {hunter.shortest && hunter.longest && (
        <View style={cardStyles.pill}>
          <Text style={cardStyles.pillText}>
            Shortest {formatDuration(hunter.shortest.seconds)} · longest{' '}
            {formatDuration(hunter.longest.seconds)}
          </Text>
        </View>
      )}
      <CoverageNote coverage={stats.setlist.coverage} color={ink} />
    </CardFrame>
  );
}

function JamCard({ stats }: { stats: RewindStats }) {
  const jam = stats.jam!;
  const fg = '#ffe8fb';
  const pink = '#ff9cf0';
  const ring = 220;
  return (
    <CardFrame background="#3b0a3f">
      <Eyebrow color="#d39bd0">The jam</Eyebrow>
      <View style={{ alignSelf: 'center', width: ring, height: ring, marginTop: 4 }}>
        <JamRing size={ring} fraction={jam.longest.seconds / 3600} color={pink} trackColor={fg} />
        <View style={[StyleSheet.absoluteFill, cardStyles.ringCenter]}>
          <Text style={[cardStyles.ringNumber, { color: pink }]}>
            {formatDuration(jam.longest.seconds)}
          </Text>
          <Text style={[cardStyles.monoSmall, { color: fg, opacity: 0.8 }]}>LONGEST TRACK</Text>
        </View>
      </View>
      <Display color={fg} size={40} style={{ textAlign: 'center', marginTop: 18 }}>
        {jam.longest.title}
      </Display>
      <Body color={fg} style={{ textAlign: 'center', marginTop: 8 }}>
        {jam.longest.artistName}, {formatShowDate(jam.longest.displayDate)}
        {jam.longest.venueName ? `, ${jam.longest.venueName}` : ''}.
        {jam.longest.plays > 1 ? ` You played it ${jam.longest.plays} times.` : ''}
      </Body>
      <View style={cardStyles.statRow}>
        <View style={cardStyles.statBox}>
          <Text style={[cardStyles.statValue, { color: fg }]}>
            {formatCount(jam.playsOver20Minutes)}
          </Text>
          <Text style={[cardStyles.statLabel, { color: fg }]}>plays of tracks over 20 minutes</Text>
        </View>
        <View style={cardStyles.statBox}>
          <Text style={[cardStyles.statValue, { color: fg }]}>
            {Math.round(jam.longest.seconds / 60)}
          </Text>
          <Text style={[cardStyles.statLabel, { color: fg }]}>minutes, start to finish</Text>
        </View>
      </View>
    </CardFrame>
  );
}

function SoundboardsCard({ stats }: { stats: RewindStats }) {
  const { soundboardPlays, otherPlays } = stats.soundboards;
  const share = soundboardPlays / (soundboardPlays + otherPlays);
  const verdict =
    share >= 0.7
      ? { title: 'Board Purist', line: 'Clean board mixes, almost every time.' }
      : share >= 0.5
        ? { title: 'Board Leaning', line: 'More often than not, straight from the board.' }
        : { title: 'Tape Agnostic', line: 'Board or not, you pressed play.' };
  return (
    <View style={{ flex: 1 }}>
      <View style={[cardStyles.half, { backgroundColor: '#0a3d62', paddingTop: 110 }]}>
        <Display color="#ffffff" size={104} lines={1}>
          {Math.round(share * 100)}%
        </Display>
        <Text style={[cardStyles.halfLabel, { color: '#ffffff' }]}>Soundboard</Text>
      </View>
      <View
        style={[
          cardStyles.half,
          { backgroundColor: '#e94f37', justifyContent: 'flex-end', paddingBottom: 48 },
        ]}
      >
        <Display color="#ffffff" size={104} lines={1}>
          {Math.round((1 - share) * 100)}%
        </Display>
        <Text style={[cardStyles.halfLabel, { color: '#ffffff' }]}>Other recordings</Text>
      </View>
      <View style={cardStyles.verdictWrap} pointerEvents="none">
        <View style={cardStyles.verdict}>
          <Display color="#111111" size={30} lines={1} style={{ textAlign: 'center' }}>
            {verdict.title}
          </Display>
          <Text style={cardStyles.verdictLine}>{verdict.line}</Text>
        </View>
      </View>
    </View>
  );
}

function ClockCard({ stats }: { stats: RewindStats }) {
  const width = useCardContentWidth();
  const { byHour, byWeekday, peakHour, peakWeekday, longestStreak } = stats.clock;
  const fg = '#dff8ff';
  const cyan = '#3cdbff';
  const clockSize = Math.min(width, 300);
  return (
    <CardFrame background="#001d24">
      <Eyebrow color="#7fb4c2">When you listen</Eyebrow>
      <Lead color={fg}>
        Your peak hour was <Text style={{ color: cyan }}>{formatHour(peakHour)}</Text>.
      </Lead>
      <View style={{ alignSelf: 'center', marginTop: 4 }}>
        <HourClock
          size={clockSize}
          byHour={byHour}
          peakHour={peakHour}
          barColor="#3a8fa3"
          peakColor={cyan}
          faceColor="#006f89"
          labelColor={fg}
        />
      </View>
      <WeekdayBars
        width={width}
        byWeekday={byWeekday}
        barColor="#006f89"
        peakColor={cyan}
        labelColor={fg}
      />
      <Body color={fg}>
        {WEEKDAYS[peakWeekday]}s were your day. Longest streak:{' '}
        <Strong>{plural(longestStreak, 'day')}</Strong> in a row with a play.
      </Body>
    </CardFrame>
  );
}

function AnniversariesCard({ stats }: { stats: RewindStats }) {
  const width = useCardContentWidth();
  const ink = '#1a1400';
  const shows = stats.anniversaries;
  const hits = new Set<number>();
  for (const show of shows) {
    const { month, day } = parseRecordingDate(show.displayDate);
    if (month && day) {
      hits.add((month - 1) * 4 + Math.min(3, Math.floor((day - 1) / 7)));
    }
  }
  const top = shows[0];
  const topDate = parseRecordingDate(top.displayDate);
  return (
    <CardFrame background="#ffd23f">
      <Eyebrow color={ink}>On this day</Eyebrow>
      <Lead color={ink}>Right show, right day</Lead>
      <Display color={ink} size={120} lines={1} style={{ marginTop: 6 }}>
        {shows.length}
      </Display>
      <Text style={[cardStyles.otdLine, { color: ink }]}>
        {shows.length === 1 ? 'show' : 'shows'} played on {shows.length === 1 ? 'its' : 'their'}{' '}
        anniversary.
      </Text>
      <View style={{ marginTop: 18 }}>
        <AnniversaryCalendar width={width} hits={hits} color={ink} />
      </View>
      <View style={[cardStyles.stub, { borderColor: ink }]}>
        <Text style={[cardStyles.stubTitle, { color: ink }]}>
          {formatShowDate(top.displayDate).replace(/, \d{4}$/, '')}
          {topDate.year ? ` · ${stats.year - topDate.year} years later` : ''}
        </Text>
        <Text style={[cardStyles.stubBody, { color: ink }]} numberOfLines={2}>
          {top.artistName}
          {top.venueName ? `, ${top.venueName}` : ''}, played on the day.
        </Text>
      </View>
    </CardFrame>
  );
}

const TRAITS: Record<PersonaTrait, { title: string; line: string }> = {
  night_owl: { title: 'The Night Owl', line: 'Most of your listening happened after 9 PM.' },
  board_purist: { title: 'The Board Purist', line: 'Soundboards, almost every time.' },
  time_traveler: {
    title: 'The Time Traveler',
    line: 'Half your plays were recorded 40 or more years ago.',
  },
  regular: { title: 'The Regular', line: 'Two weeks straight, at least, with a show on.' },
};

export function personaTitle(traits: PersonaTrait[]) {
  return traits[0] ? TRAITS[traits[0]].title : undefined;
}

function PersonaCard({ stats }: { stats: RewindStats }) {
  const ink = '#10070f';
  const traits = stats.persona.traits;
  return (
    <CardFrame
      background="#ffd23f"
      backdrop={
        <CardGradient
          kind="linear"
          angle="diagonal"
          stops={[
            [0, '#ff7a1a'],
            [0.3, '#ffd23f'],
            [0.55, '#7dffc2'],
            [0.8, '#3cdbff'],
            [1, '#ff9cf0'],
          ]}
        />
      }
    >
      <View style={cardStyles.badge}>
        <Text style={cardStyles.badgeKicker}>YOU ARE</Text>
        <Display color="#fff6e8" size={44} lines={3} style={{ textAlign: 'center' }}>
          {personaTitle(traits)?.replace(/^The /, 'The\n')}
        </Display>
      </View>
      <View style={{ marginTop: 28, gap: 10 }}>
        {traits.map((trait) => (
          <View key={trait} style={cardStyles.trait}>
            <Text style={[cardStyles.traitText, { color: ink }]}>
              <Text style={{ fontWeight: '800' }}>{TRAITS[trait].title.replace(/^The /, '')}.</Text>{' '}
              {TRAITS[trait].line}
            </Text>
          </View>
        ))}
      </View>
      <Footnote color={ink}>Your {stats.year} on Relisten</Footnote>
    </CardFrame>
  );
}

const cardStyles = StyleSheet.create({
  coverSmall: {
    fontSize: 17,
    fontWeight: '600',
    opacity: 0.85,
    marginTop: 26,
    marginBottom: 4,
  },
  tapeLabel: {
    marginTop: 18,
    alignSelf: 'flex-start',
    backgroundColor: '#f3f0e2',
    borderRadius: 4,
    paddingHorizontal: 12,
    paddingVertical: 10,
    transform: [{ rotate: '-2deg' }],
  },
  tapeLabelText: {
    fontFamily: HAND_FONT,
    fontSize: 22,
    color: '#1b1b1b',
  },
  tapeLabelSub: {
    fontFamily: MONO_BOLD,
    fontSize: 10,
    letterSpacing: 1,
    color: '#1b1b1b',
    opacity: 0.6,
    marginTop: 4,
  },
  counter: {
    flexDirection: 'row',
    gap: 6,
    marginTop: 8,
    marginBottom: 10,
  },
  counterDigit: {
    flex: 1,
    backgroundColor: '#1d0c00',
    borderRadius: 8,
    paddingVertical: 12,
    alignItems: 'center',
    overflow: 'hidden',
  },
  counterSheen: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '45%',
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
  counterText: {
    fontFamily: MONO_BOLD,
    fontSize: 58,
    lineHeight: 64,
    color: '#fff4e6',
  },
  monoSmall: {
    fontFamily: MONO_BOLD,
    fontSize: 11,
    letterSpacing: 1,
  },
  venueRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 10,
    paddingVertical: 9,
  },
  venueText: {
    fontFamily: MONO_BOLD,
    fontSize: 14,
    flexShrink: 1,
  },
  setlistTitle: {
    fontFamily: HAND_FONT,
    fontSize: 32,
    lineHeight: RULE * 2,
  },
  setLabel: {
    fontFamily: MONO_BOLD,
    fontSize: 14,
    letterSpacing: 1.5,
    textTransform: 'uppercase',
    lineHeight: RULE,
  },
  setSong: {
    fontFamily: SCRIPT_FONT,
    fontSize: 24,
    lineHeight: RULE,
  },
  setCount: {
    fontFamily: MONO,
    fontSize: 11,
    opacity: 0.55,
  },
  pill: {
    marginTop: 22,
    backgroundColor: '#2a1e0b',
    borderRadius: 999,
    paddingVertical: 12,
    paddingHorizontal: 16,
    alignItems: 'center',
  },
  pillText: {
    color: '#f1e6c8',
    fontWeight: '700',
    fontSize: 15,
  },
  ringCenter: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringNumber: {
    fontFamily: MONO_BOLD,
    fontSize: 42,
  },
  statRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 24,
  },
  statBox: {
    flex: 1,
    borderWidth: 1,
    borderColor: 'rgba(255,232,251,0.3)',
    borderRadius: 12,
    padding: 12,
  },
  statValue: {
    fontFamily: MONO_BOLD,
    fontSize: 26,
  },
  statLabel: {
    fontSize: 13,
    opacity: 0.8,
    marginTop: 2,
  },
  half: {
    flex: 1,
    paddingHorizontal: 28,
    justifyContent: 'flex-start',
  },
  halfLabel: {
    fontFamily: MONO_BOLD,
    fontSize: 13,
    letterSpacing: 2,
    textTransform: 'uppercase',
  },
  verdictWrap: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    justifyContent: 'center',
    paddingHorizontal: 28,
  },
  verdict: {
    backgroundColor: '#ffffff',
    borderRadius: 18,
    padding: 16,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
  },
  verdictLine: {
    fontSize: 14,
    color: '#111111',
    marginTop: 4,
    textAlign: 'center',
  },
  otdLine: {
    marginTop: -6,
    fontSize: 17,
    fontWeight: '700',
    lineHeight: 22,
  },
  stub: {
    marginTop: 24,
    borderWidth: 2,
    borderStyle: 'dashed',
    borderRadius: 10,
    padding: 12,
  },
  stubTitle: {
    fontFamily: MONO_BOLD,
    fontSize: 13,
  },
  stubBody: {
    fontSize: 15,
    marginTop: 4,
  },
  badge: {
    alignSelf: 'center',
    width: 210,
    height: 210,
    borderRadius: 105,
    backgroundColor: '#10070f',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    marginTop: 18,
    borderWidth: 8,
    borderColor: 'rgba(16,7,15,0.2)',
  },
  badgeKicker: {
    fontFamily: MONO_BOLD,
    fontSize: 11,
    letterSpacing: 2,
    color: '#fff6e8',
    opacity: 0.7,
    marginBottom: 4,
  },
  trait: {
    backgroundColor: 'rgba(255,255,255,0.72)',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  traitText: {
    fontSize: 15,
    lineHeight: 20,
  },
});
