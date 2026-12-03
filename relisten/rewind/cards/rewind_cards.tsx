import { StyleSheet, Text, View } from 'react-native';
import Svg, { Line } from 'react-native-svg';
import type { Persona, PersonaTrait, RewindStats } from '@/relisten/rewind/compute_rewind';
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
import { SummaryCard } from '@/relisten/rewind/cards/summary_card';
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
import {
  DISPLAY_FONT,
  HAND_FONT,
  LEAD_FONT,
  MONO,
  MONO_BOLD,
  SCRIPT_FONT,
} from '@/relisten/rewind/graphics/fonts';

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
    case 'summary':
      return <SummaryCard stats={stats} />;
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
      <View style={{ alignItems: 'center', marginTop: 8, marginBottom: 28 }}>
        <Cassette
          width={width * 0.86}
          palette={CASSETTE_PALETTES.cover}
          spinning
          title={`Rewind ${stats.year}`}
          subtitle={`${formatCount(stats.totals.shows)} SHOWS · ${formatCount(stats.totals.plays)} TRACKS`}
        />
      </View>
      <Eyebrow color="#7fe6ff">Relisten Rewind</Eyebrow>
      <Display color={fg} size={76} lines={1}>
        Your {stats.year}
      </Display>
      <Body color={fg}>
        {plural(stats.totals.shows, 'show')} from {plural(stats.totals.artists, 'artist')}.{' '}
        {plural(stats.totals.plays, 'track')}, {formatAboutHours(stats.totals.estimatedSeconds)} of
        live music.
      </Body>
      <Footnote color={fg} align="right">
        Tap to start ▸
      </Footnote>
    </CardFrame>
  );
}

function TapesCard({ stats }: { stats: RewindStats }) {
  const width = useCardContentWidth();
  const ink = '#1d0c00';
  const digits = String(stats.totals.shows).padStart(4, '0').split('');
  const shown = Math.min(stats.totals.shows, 72);
  // A cassette in its case is about 17 mm thick.
  const stackFeet = (stats.totals.shows * 17) / 304.8;
  return (
    <CardFrame background="#ff7a1a">
      <Eyebrow color={ink}>Shows</Eyebrow>
      <View style={cardStyles.counter} accessibilityLabel={`${stats.totals.shows} shows`}>
        {digits.map((digit, index) => (
          <View key={index} style={cardStyles.counterDigit}>
            <View style={cardStyles.counterSheen} />
            <Text style={cardStyles.counterText}>{digit}</Text>
          </View>
        ))}
      </View>
      <Display color={ink} size={28}>
        different shows
      </Display>
      <View style={{ marginTop: 20 }}>
        <CassetteShelf width={width} count={shown} shell={ink} window="#ff7a1a" />
      </View>
      {stats.totals.shows > shown && (
        <Text style={[cardStyles.monoSmall, { color: ink, marginTop: 6 }]}>
          + {formatCount(stats.totals.shows - shown)} more
        </Text>
      )}
      <Body color={ink} style={{ fontWeight: '600' }}>
        One tape for each show, from {plural(stats.totals.artists, 'artist')}.
        {stackFeet >= 1
          ? ` Stacked in their cases, they'd stand ${stackFeet.toFixed(stackFeet < 10 ? 1 : 0)} feet tall.`
          : ''}
      </Body>
      <Footnote color={ink}>{plural(stats.totals.plays, 'track')} played</Footnote>
    </CardFrame>
  );
}

function TimeMachineCard({ stats }: { stats: RewindStats }) {
  const width = useCardContentWidth();
  const fg = '#f6f1ff';
  const { byYear, peakYear, averageAgeYears, oldest } = stats.timeMachine;
  return (
    <CardFrame background="#12122a">
      <Eyebrow color="#a99ccc">Recording years</Eyebrow>
      <Lead color={fg}>Your most-played recording year</Lead>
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
          The average recording you played was{' '}
          <Strong>{Math.round(averageAgeYears)} years old</Strong>.
        </Body>
      )}
      {oldest && (
        <Body color={fg} style={{ marginTop: 8 }}>
          Oldest: {oldest.artistName}, {formatShowDate(oldest.displayDate)}
          {oldest.venueName ? ` at ${placeLine(oldest.venueName, oldest.venueLocation)}` : ''}.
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
      <Eyebrow color="#8fc7ae">Venues</Eyebrow>
      <Lead color={fg}>Your most-played venue</Lead>
      <Display color={mint} size={58} style={{ marginTop: 14 }}>
        {home.name}
      </Display>
      {home.location && (
        <Text style={[cardStyles.venueLocation, { color: mint }]}>{home.location}</Text>
      )}
      <Body color={fg} style={{ marginTop: 8, opacity: 0.85 }}>
        {plural(home.plays, 'track')} from {plural(home.shows, 'show')}
      </Body>
      <View style={{ marginTop: 22 }}>
        {stats.venues.top.map((venue, index) => (
          <View key={venue.key}>
            <View style={cardStyles.venueRow}>
              <Text style={[cardStyles.venueRank, { color: index === 0 ? mint : fg }]}>
                {index + 1}
              </Text>
              <View style={{ flex: 1 }}>
                <Text
                  style={[cardStyles.venueText, { color: index === 0 ? mint : fg }]}
                  numberOfLines={1}
                >
                  {venue.name}
                </Text>
                {venue.location && (
                  <Text style={[cardStyles.venueDetail, { color: fg }]} numberOfLines={1}>
                    {venue.location}
                  </Text>
                )}
              </View>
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

/** "Barton Hall, Ithaca, NY", or just the venue when its location is unknown. */
function placeLine(venueName: string, location?: string) {
  return location ? `${venueName}, ${location}` : venueName;
}

const RULE = 30;
/** Songs the setlist card has room for, at two rules each. */
const SETLIST_ROWS = 8;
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
  const { songs } = stats.setlist;
  // Each song takes two rules: the song, then its band underneath.
  const shown = songs.slice(0, SETLIST_ROWS);
  return (
    <CardFrame
      background="#f7f5ee"
      backdrop={<NotebookPaper />}
      // Every row is one rule tall and starts on a rule, so the writing sits on the lines.
      style={{ paddingLeft: 48, justifyContent: 'flex-start', paddingTop: RULE_TOP + RULE }}
    >
      <Text style={[cardStyles.setlistTitle, { color: ink }]}>Your {stats.year} setlist</Text>
      <Text style={[cardStyles.monoSmall, { color: ink, opacity: 0.6, lineHeight: RULE }]}>
        MOST-PLAYED SONGS
      </Text>
      {shown.map((song, index) => (
        <View key={song.id}>
          <Text
            style={[cardStyles.setSong, cardStyles.setSongWithArtist, { color: ink }]}
            numberOfLines={1}
          >
            <Text style={[cardStyles.setRank, { color: red }]}>{index + 1}. </Text>
            {song.name}
            <Text style={cardStyles.setCount}> ×{song.plays}</Text>
          </Text>
          <Text style={[cardStyles.setArtist, { color: ink }]} numberOfLines={1}>
            {song.artistName}
          </Text>
        </View>
      ))}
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
    label: `${formatShortShowDate(show.displayDate)} ${show.venueName ?? show.artistName}${show.venueLocation ? `, ${show.venueLocation}` : ''}`,
    plays: show.plays,
  }));
  return (
    <CardFrame background="#f1e6c8">
      <Eyebrow color={ink}>Version hunter</Eyebrow>
      <Lead color={ink}>The song you heard at the most shows</Lead>
      <Display color={ink} size={52} lines={3} style={{ marginTop: 8 }}>
        {hunter.songName}
      </Display>
      <Body color={ink} style={{ fontWeight: '600' }}>
        {plural(hunter.showCount, 'different show')}
        {years.length > 1 ? `, from ${Math.min(...years)} to ${Math.max(...years)}` : ''}.
      </Body>
      <View style={{ marginTop: 16 }}>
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
            Shortest {formatDuration(hunter.shortest.seconds)} · Longest{' '}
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
  const ring = 176;
  return (
    <CardFrame background="#3b0a3f" style={{ alignItems: 'center', justifyContent: 'flex-start' }}>
      <Eyebrow color="#d39bd0">Longest track</Eyebrow>
      <View style={{ width: ring, height: ring, marginTop: 4 }}>
        <JamRing size={ring} fraction={jam.longest.seconds / 3600} color={pink} trackColor={fg} />
        <View style={[StyleSheet.absoluteFill, cardStyles.ringCenter]}>
          <Text style={[cardStyles.ringNumber, { color: pink }]}>
            {formatDuration(jam.longest.seconds)}
          </Text>
        </View>
      </View>
      <Display color={fg} size={38} style={{ textAlign: 'center', marginTop: 14 }}>
        {jam.longest.title}
      </Display>
      <Body color={fg} style={{ textAlign: 'center', marginTop: 6 }}>
        {jam.longest.artistName}, {formatShowDate(jam.longest.displayDate)}
        {jam.longest.venueName
          ? `\n${placeLine(jam.longest.venueName, jam.longest.venueLocation)}`
          : ''}
      </Body>

      <View style={cardStyles.longTracks}>
        <Text style={[cardStyles.longTracksTitle, { color: pink }]}>
          MOST-PLAYED TRACKS OVER 15 MINUTES
        </Text>
        {jam.topLongTracks.map((track, index) => (
          <View key={track.uuid} style={cardStyles.longTrackRow}>
            <Text style={[cardStyles.longTrackRank, { color: pink }]}>{index + 1}</Text>
            <View style={{ flex: 1 }}>
              <Text style={[cardStyles.longTrackTitle, { color: fg }]} numberOfLines={1}>
                {track.title}
              </Text>
              <Text style={[cardStyles.longTrackDetail, { color: fg }]} numberOfLines={1}>
                {track.artistName} · {formatShortShowDate(track.displayDate)} ·{' '}
                {formatDuration(track.seconds)}
              </Text>
            </View>
            <Text style={[cardStyles.longTrackPlays, { color: fg }]}>×{track.plays}</Text>
          </View>
        ))}
      </View>
    </CardFrame>
  );
}

function SoundboardsCard({ stats }: { stats: RewindStats }) {
  const { soundboardPlays, otherPlays } = stats.soundboards;
  const share = soundboardPlays / (soundboardPlays + otherPlays);
  return (
    <View style={{ flex: 1 }}>
      {/* The colors split the screen in the real proportion; the numbers sit on top. */}
      <View style={{ flex: share, backgroundColor: '#0a3d62' }} />
      <View style={{ flex: 1 - share, backgroundColor: '#e94f37' }} />
      <View style={[StyleSheet.absoluteFill, cardStyles.splitContent]} pointerEvents="none">
        <View>
          <Eyebrow color="#ffffff">Recordings</Eyebrow>
          <Display color="#ffffff" size={104} lines={1} style={cardStyles.bigPercent}>
            {Math.round(share * 100)}%
          </Display>
          <Text style={[cardStyles.halfLabel, { color: '#ffffff' }]}>Soundboard</Text>
        </View>
        <View>
          <Display color="#ffffff" size={104} lines={1} style={cardStyles.bigPercent}>
            {Math.round((1 - share) * 100)}%
          </Display>
          <Text style={[cardStyles.halfLabel, { color: '#ffffff' }]}>Audience and other</Text>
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
        You listened most around <Text style={{ color: cyan }}>{formatHour(peakHour)}</Text>.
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
        Your busiest day was {WEEKDAYS[peakWeekday]}. Your longest streak was{' '}
        <Strong>{plural(longestStreak, 'day')}</Strong> in a row with at least one play.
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
  return (
    <CardFrame background="#ffd23f">
      <Eyebrow color={ink}>On this day</Eyebrow>
      <Lead color={ink}>
        {shows.length === 1
          ? 'You played 1 show on its anniversary'
          : `You played ${shows.length} shows on their anniversaries`}
      </Lead>
      <View style={{ marginTop: 18 }}>
        <AnniversaryCalendar width={width} hits={hits} color={ink} />
      </View>
      <View style={{ marginTop: 18, gap: 10 }}>
        {shows.slice(0, 3).map((show) => {
          const recordedYear = parseRecordingDate(show.displayDate).year;
          return (
            <View key={show.uuid} style={[cardStyles.stub, { borderColor: ink }]}>
              <Display color={ink} size={30} lines={1} uppercase={false}>
                {formatShowDate(show.displayDate)}
              </Display>
              <Text style={[cardStyles.stubBody, { color: ink }]} numberOfLines={2}>
                {show.artistName}
                {show.venueName ? ` · ${placeLine(show.venueName, show.venueLocation)}` : ''}
              </Text>
              {recordedYear && (
                <Text style={[cardStyles.stubTitle, { color: ink }]}>
                  {stats.year - recordedYear} YEARS TO THE DAY
                </Text>
              )}
            </View>
          );
        })}
      </View>
    </CardFrame>
  );
}

/**
 * Each trait's name, how to show the number behind it, and what that number
 * counts. Shares show as percentages; counts as plain numbers.
 */
const TRAITS: Record<PersonaTrait, { title: string; format: 'share' | 'count'; unit: string }> = {
  night_owl: {
    title: 'The Night Owl',
    format: 'share',
    unit: 'of plays started between 9 PM and 4 AM',
  },
  early_bird: {
    title: 'The Early Bird',
    format: 'share',
    unit: 'of plays started between 5 and 10 AM',
  },
  weekend_warrior: {
    title: 'The Weekend Warrior',
    format: 'share',
    unit: 'of plays were on a Saturday or Sunday',
  },
  board_purist: {
    title: 'The Board Purist',
    format: 'share',
    unit: 'of plays were soundboard recordings',
  },
  time_traveler: {
    title: 'The Time Traveler',
    format: 'share',
    unit: 'of plays were recorded 40 or more years earlier',
  },
  jam_chaser: {
    title: 'The Jam Chaser',
    format: 'share',
    unit: 'of listening time was tracks over 15 minutes',
  },
  loyalist: {
    title: 'The Loyalist',
    format: 'share',
    unit: 'of plays were your top artist',
  },
  explorer: {
    title: 'The Explorer',
    format: 'count',
    unit: 'different artists',
  },
  deep_diver: {
    title: 'The Deep Diver',
    format: 'count',
    unit: 'different shows',
  },
  rewinder: {
    title: 'The Rewinder',
    format: 'count',
    unit: 'days you played your most-replayed show',
  },
  regular: {
    title: 'The Regular',
    format: 'count',
    unit: 'days in a row with at least one play',
  },
  living_room_dj: {
    title: 'The Living Room DJ',
    format: 'share',
    unit: 'of plays went to Sonos',
  },
};

function traitValue(trait: PersonaTrait, persona: Persona) {
  const measure = persona.measures[trait];
  return TRAITS[trait].format === 'share' ? percent(measure) : formatCount(measure);
}

function percent(share: number) {
  return `${Math.round(share * 100)}%`;
}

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
            <Text style={[cardStyles.traitValue, { color: ink }]}>
              {traitValue(trait, stats.persona)}
            </Text>
            <View style={{ flex: 1 }}>
              <Text style={[cardStyles.traitTitle, { color: ink }]}>{TRAITS[trait].title}</Text>
              <Text style={[cardStyles.traitUnit, { color: ink }]}>{TRAITS[trait].unit}</Text>
            </View>
          </View>
        ))}
      </View>
    </CardFrame>
  );
}

const cardStyles = StyleSheet.create({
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
  venueRank: {
    fontFamily: MONO_BOLD,
    fontSize: 14,
    width: 18,
  },
  venueLocation: {
    fontFamily: MONO_BOLD,
    fontSize: 14,
    letterSpacing: 1,
    marginTop: 4,
  },
  venueDetail: {
    fontFamily: MONO,
    fontSize: 11,
    opacity: 0.7,
    marginTop: 2,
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
  setSong: {
    fontFamily: SCRIPT_FONT,
    fontSize: 24,
    lineHeight: RULE,
  },
  setRank: {
    fontFamily: MONO_BOLD,
    fontSize: 14,
  },
  // A song and its band share two rules: the song sits on the first rule,
  // the band tucks right under it.
  setSongWithArtist: {
    lineHeight: RULE + 4,
  },
  setArtist: {
    fontFamily: MONO,
    fontSize: 11,
    letterSpacing: 0.5,
    lineHeight: 14,
    paddingBottom: RULE - 4 - 14,
    paddingLeft: 26,
    opacity: 0.6,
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
    fontSize: 32,
  },
  bigPercent: {
    // The condensed face's figures rise above its ascent; give them room.
    lineHeight: 128,
    paddingTop: 8,
  },
  longTracks: {
    alignSelf: 'stretch',
    marginTop: 22,
    gap: 10,
  },
  longTracksTitle: {
    fontFamily: MONO_BOLD,
    fontSize: 11,
    letterSpacing: 1.5,
  },
  longTrackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  longTrackRank: {
    fontFamily: MONO_BOLD,
    fontSize: 16,
    width: 16,
  },
  longTrackTitle: {
    fontFamily: LEAD_FONT,
    fontSize: 18,
  },
  longTrackDetail: {
    fontFamily: MONO,
    fontSize: 11,
    opacity: 0.75,
    marginTop: 2,
  },
  longTrackPlays: {
    fontFamily: MONO_BOLD,
    fontSize: 15,
  },
  splitContent: {
    justifyContent: 'space-between',
    paddingHorizontal: 28,
    paddingTop: 110,
    paddingBottom: 48,
  },
  halfLabel: {
    fontFamily: MONO_BOLD,
    fontSize: 13,
    letterSpacing: 2,
    textTransform: 'uppercase',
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
  trait: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: 'rgba(255,255,255,0.72)',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  traitValue: {
    fontFamily: DISPLAY_FONT,
    fontSize: 40,
    lineHeight: 44,
    minWidth: 76,
  },
  traitTitle: {
    fontFamily: LEAD_FONT,
    fontSize: 18,
  },
  traitUnit: {
    fontFamily: MONO,
    fontSize: 11,
    lineHeight: 14,
    marginTop: 2,
    opacity: 0.75,
  },
  badgeKicker: {
    fontFamily: MONO_BOLD,
    fontSize: 11,
    letterSpacing: 2,
    color: '#fff6e8',
    opacity: 0.7,
    marginBottom: 4,
  },
});
