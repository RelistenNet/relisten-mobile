import { StyleSheet, Text, View } from 'react-native';
import type { PersonaTrait, RewindStats } from '@/relisten/rewind/compute_rewind';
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
  Eyebrow,
  Footnote,
  Headline,
  MONO,
  RankRow,
} from '@/relisten/rewind/cards/card_kit';

/** Below this share of normalized plays, the song cards say how much matched. */
const COVERAGE_NOTE_BELOW = 0.98;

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
  const fg = '#e9fbff';
  return (
    <CardFrame background="#003b4a">
      <Eyebrow color="#7fe6ff">Relisten Rewind</Eyebrow>
      <Headline color={fg} size={64}>
        {stats.year}
      </Headline>
      <Headline color="#3cdbff" size={88} style={{ marginTop: 36 }}>
        {formatCount(stats.totals.shows)}
      </Headline>
      <Body color={fg}>shows, from {plural(stats.totals.artists, 'artist')}</Body>
      <Body color={fg}>
        {plural(stats.totals.plays, 'track')} played,{' '}
        {formatAboutHours(stats.totals.estimatedSeconds)}
      </Body>
      <Footnote color="#7fe6ff">Tap to keep going →</Footnote>
    </CardFrame>
  );
}

function TapesCard({ stats }: { stats: RewindStats }) {
  const fg = '#1d0c00';
  const shown = Math.min(stats.totals.shows, 60);
  return (
    <CardFrame background="#ff7a1a">
      <Eyebrow color={fg}>The tape counter</Eyebrow>
      <Headline color={fg} size={56}>
        {formatCount(stats.totals.shows)} tapes
      </Headline>
      <Body color={fg}>One cassette for every show you put on this year.</Body>
      <View style={cardStyles.tapes}>
        {Array.from({ length: shown }, (_, index) => (
          <View key={index} style={cardStyles.tape}>
            <View style={cardStyles.tapeWindow} />
          </View>
        ))}
      </View>
      {stats.totals.shows > shown && (
        <Footnote color={fg}>+{formatCount(stats.totals.shows - shown)} more on the shelf</Footnote>
      )}
    </CardFrame>
  );
}

function TimeMachineCard({ stats }: { stats: RewindStats }) {
  const fg = '#f6f1ff';
  const muted = '#a99ccc';
  const { byYear, peakYear, averageAgeYears, oldest } = stats.timeMachine;
  const max = Math.max(...byYear.map((entry) => entry.plays));
  return (
    <CardFrame background="#12122a">
      <Eyebrow color={muted}>Time machine</Eyebrow>
      <Body color={fg} style={{ marginTop: 0 }}>
        You spent the most time in
      </Body>
      <Headline color="#c7a7ff" size={84}>
        {peakYear}
      </Headline>
      <View style={cardStyles.yearBars}>
        {byYear.map((entry) => (
          <View
            key={entry.year}
            style={[
              cardStyles.yearBar,
              {
                height: Math.max(3, (entry.plays / max) * 120),
                backgroundColor: entry.year === peakYear ? '#c7a7ff' : '#4a4378',
              },
            ]}
          />
        ))}
      </View>
      <View style={cardStyles.yearAxis}>
        <Text style={[cardStyles.axisLabel, { color: muted }]}>{byYear[0]?.year}</Text>
        <Text style={[cardStyles.axisLabel, { color: muted }]}>
          {byYear[byYear.length - 1]?.year}
        </Text>
      </View>
      {averageAgeYears !== undefined && (
        <Body color={fg}>
          The average recording you played was {Math.round(averageAgeYears)} years old.
        </Body>
      )}
      {oldest && (
        <Footnote color={muted}>
          Oldest: {oldest.artistName}, {formatShowDate(oldest.displayDate)}
        </Footnote>
      )}
    </CardFrame>
  );
}

function HomeVenueCard({ stats }: { stats: RewindStats }) {
  const fg = '#e6fff4';
  const muted = '#8fc7ae';
  const [home, ...rest] = stats.venues.top;
  return (
    <CardFrame background="#0d2b22">
      <Eyebrow color={muted}>Your home venue</Eyebrow>
      <Headline color={fg} size={44}>
        {home.name}
      </Headline>
      <Body color={fg}>
        {plural(home.plays, 'track')} from {plural(home.shows, 'show')} there.
      </Body>
      <View style={{ marginTop: 28 }}>
        {rest.map((venue, index) => (
          <RankRow
            key={venue.key}
            rank={index + 2}
            title={venue.name}
            value={formatCount(venue.plays)}
            color={fg}
            muted={muted}
          />
        ))}
      </View>
      <Footnote color={muted}>{plural(stats.venues.knownCount, 'venue')} this year</Footnote>
    </CardFrame>
  );
}

function SetlistCard({ stats }: { stats: RewindStats }) {
  const ink = '#16233a';
  const muted = '#5b6b85';
  const { songs, segue, coverage } = stats.setlist;
  const sets = [
    { label: 'Set I', songs: songs.slice(0, 3) },
    { label: 'Set II', songs: songs.slice(3, 7) },
    { label: 'Encore', songs: songs.slice(7, 8) },
  ];
  const segueKey = segue ? `${segue.from}>${segue.to}` : undefined;
  return (
    <CardFrame background="#f7f5ee" style={{ paddingLeft: 44 }}>
      <View style={cardStyles.marginLine} />
      <Eyebrow color={muted}>Your {stats.year} setlist</Eyebrow>
      <Body color={muted} style={{ marginTop: 0, fontSize: 14 }}>
        The songs on the tracks you played most
      </Body>
      {sets.map((set) => (
        <View key={set.label} style={{ marginTop: 18 }}>
          <Text style={[cardStyles.setLabel, { color: '#b3322d' }]}>{set.label}</Text>
          {set.songs.map((song, index) => {
            const next = set.songs[index + 1];
            const segues = next && segueKey === `${song.name}>${next.name}`;
            return (
              <Text key={song.id} style={[cardStyles.setSong, { color: ink }]} numberOfLines={1}>
                {song.name}
                {segues ? ' >' : ''}
              </Text>
            );
          })}
        </View>
      ))}
      {segue && (
        <Body color={ink} style={{ fontSize: 15 }}>
          Favorite segue: {segue.from} &gt; {segue.to}
        </Body>
      )}
      <CoverageNote coverage={coverage} color={muted} />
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
  const fg = '#fff6e5';
  const muted = '#d8b98a';
  return (
    <CardFrame background="#3a2412">
      <Eyebrow color={muted}>Version hunter</Eyebrow>
      <Headline color={fg} size={48}>
        {hunter.songName}
      </Headline>
      <Body color={fg}>from {plural(hunter.showCount, 'different show')}</Body>
      <View style={{ marginTop: 24 }}>
        {hunter.topShows.map((show) => (
          <RankRow
            key={show.uuid}
            title={formatShowDate(show.displayDate)}
            detail={show.venueName ?? show.artistName}
            value={`×${show.plays}`}
            color={fg}
            muted={muted}
          />
        ))}
        {hunter.moreShows > 0 && (
          <Text style={[cardStyles.more, { color: muted }]}>
            + {formatCount(hunter.moreShows)} more
          </Text>
        )}
      </View>
      {hunter.shortest && hunter.longest && (
        <Footnote color={muted}>
          Shortest {formatDuration(hunter.shortest.seconds)} (
          {formatShortShowDate(hunter.shortest.displayDate)}) · longest{' '}
          {formatDuration(hunter.longest.seconds)} (
          {formatShortShowDate(hunter.longest.displayDate)})
        </Footnote>
      )}
      <CoverageNote coverage={stats.setlist.coverage} color={muted} />
    </CardFrame>
  );
}

function JamCard({ stats }: { stats: RewindStats }) {
  const jam = stats.jam!;
  const fg = '#ffe8fb';
  const muted = '#d39bd0';
  return (
    <CardFrame background="#3b0a3f">
      <Eyebrow color={muted}>The longest track you played</Eyebrow>
      <Headline color="#ff9cf0" size={92}>
        {formatDuration(jam.longest.seconds)}
      </Headline>
      <Headline color={fg} size={34} style={{ marginTop: 12 }}>
        {jam.longest.title}
      </Headline>
      <Body color={fg}>
        {jam.longest.artistName}, {formatShowDate(jam.longest.displayDate)}
      </Body>
      {jam.playsOver20Minutes > 0 && (
        <Footnote color={muted}>
          {plural(jam.playsOver20Minutes, 'play')} of tracks over 20 minutes
        </Footnote>
      )}
    </CardFrame>
  );
}

function SoundboardsCard({ stats }: { stats: RewindStats }) {
  const { soundboardPlays, otherPlays } = stats.soundboards;
  const share = soundboardPlays / (soundboardPlays + otherPlays);
  return (
    <View style={{ flex: 1 }}>
      <View style={[cardStyles.split, { flex: Math.max(share, 0.25), backgroundColor: '#0a3d62' }]}>
        <Eyebrow color="#9cc9ea">Straight from the board</Eyebrow>
        <Headline color="#ffffff" size={80}>
          {Math.round(share * 100)}%
        </Headline>
        <Body color="#ffffff">of your plays were soundboard recordings</Body>
      </View>
      <View
        style={[cardStyles.split, { flex: Math.max(1 - share, 0.25), backgroundColor: '#e94f37' }]}
      >
        <Headline color="#ffffff" size={56}>
          {Math.round((1 - share) * 100)}%
        </Headline>
        <Body color="#ffffff">other recordings: audience tapes, matrices and the rest</Body>
      </View>
    </View>
  );
}

function ClockCard({ stats }: { stats: RewindStats }) {
  const { byHour, peakHour, peakWeekday, longestStreak } = stats.clock;
  const fg = '#dff8ff';
  const muted = '#7fb4c2';
  const max = Math.max(...byHour);
  return (
    <CardFrame background="#001d24">
      <Eyebrow color={muted}>When you listen</Eyebrow>
      <Headline color={fg} size={52}>
        {WEEKDAYS[peakWeekday]}s around {formatHour(peakHour)}
      </Headline>
      <View style={cardStyles.hourBars}>
        {byHour.map((count, hour) => (
          <View
            key={hour}
            style={[
              cardStyles.hourBar,
              {
                height: Math.max(2, (count / Math.max(max, 1)) * 110),
                backgroundColor: hour === peakHour ? '#3cdbff' : '#1f4e5a',
              },
            ]}
          />
        ))}
      </View>
      <View style={cardStyles.yearAxis}>
        {['12 AM', '6 AM', '12 PM', '6 PM'].map((label) => (
          <Text key={label} style={[cardStyles.axisLabel, { color: muted }]}>
            {label}
          </Text>
        ))}
      </View>
      <Headline color="#3cdbff" size={72} style={{ marginTop: 36 }}>
        {longestStreak}
      </Headline>
      <Body color={fg} style={{ marginTop: 4 }}>
        {longestStreak === 1 ? 'day with a play, at most, in a row' : 'days in a row with a play'}
      </Body>
    </CardFrame>
  );
}

function AnniversariesCard({ stats }: { stats: RewindStats }) {
  const fg = '#1a1400';
  const muted = '#6b5a00';
  const shows = stats.anniversaries;
  return (
    <CardFrame background="#ffd23f">
      <Eyebrow color={muted}>On this day</Eyebrow>
      <Headline color={fg} size={44}>
        {shows.length === 1
          ? 'You played a show on its anniversary'
          : `${formatCount(shows.length)} shows on their anniversaries`}
      </Headline>
      <View style={{ marginTop: 24 }}>
        {shows.slice(0, 5).map((show) => (
          <RankRow
            key={show.uuid}
            title={`${show.artistName}, ${formatShowDate(show.displayDate)}`}
            detail={show.venueName}
            color={fg}
            muted={muted}
          />
        ))}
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
  const fg = '#10070f';
  const traits = stats.persona.traits;
  return (
    <CardFrame background="#ffb36b">
      <Eyebrow color={fg}>Your {stats.year} persona</Eyebrow>
      <Headline color={fg} size={60}>
        {personaTitle(traits)}
      </Headline>
      <View style={{ marginTop: 28, gap: 14 }}>
        {traits.map((trait) => (
          <View key={trait} style={cardStyles.trait}>
            <Text style={[cardStyles.traitTitle, { color: fg }]}>{TRAITS[trait].title}</Text>
            <Text style={[cardStyles.traitLine, { color: fg }]}>{TRAITS[trait].line}</Text>
          </View>
        ))}
      </View>
    </CardFrame>
  );
}

const cardStyles = StyleSheet.create({
  tapes: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 28,
  },
  tape: {
    width: 38,
    height: 24,
    borderRadius: 3,
    backgroundColor: '#1d0c00',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tapeWindow: {
    width: 20,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#ffb27a',
  },
  yearBars: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    height: 124,
    gap: 2,
    marginTop: 28,
  },
  yearBar: {
    flex: 1,
    borderRadius: 2,
  },
  yearAxis: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 6,
  },
  axisLabel: {
    fontFamily: MONO,
    fontSize: 11,
  },
  marginLine: {
    position: 'absolute',
    left: 30,
    top: 0,
    bottom: 0,
    width: 2,
    backgroundColor: '#f0a3a3',
  },
  setLabel: {
    fontFamily: MONO,
    fontSize: 13,
    letterSpacing: 1.5,
    textTransform: 'uppercase',
    marginBottom: 4,
  },
  setSong: {
    fontSize: 24,
    fontWeight: '700',
    lineHeight: 32,
  },
  more: {
    fontFamily: MONO,
    fontSize: 14,
    marginTop: 6,
  },
  split: {
    justifyContent: 'flex-end',
    paddingHorizontal: 28,
    paddingVertical: 32,
  },
  hourBars: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    height: 114,
    gap: 3,
    marginTop: 28,
  },
  hourBar: {
    flex: 1,
    borderRadius: 2,
  },
  trait: {
    borderTopWidth: 2,
    borderTopColor: '#10070f',
    paddingTop: 10,
  },
  traitTitle: {
    fontSize: 20,
    fontWeight: '800',
  },
  traitLine: {
    fontSize: 16,
    marginTop: 4,
  },
});
