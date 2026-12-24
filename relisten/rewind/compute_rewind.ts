import type { RewindPlay } from '@/relisten/rewind/rewind_play';

/**
 * Rewind's numbers for one year, computed from a fixed array of plays. A
 * "play" is one history row: a track that crossed the play threshold, which
 * says the track was played, not how much of it was heard.
 */
export interface RewindStats {
  year: number;
  totals: {
    plays: number;
    shows: number;
    artists: number;
    /** About how long the listener listened; see `estimateListeningSeconds`. */
    estimatedSeconds: number;
  };
  topArtists: RankedArtist[];
  topShows: RankedShow[];
  timeMachine: TimeMachine;
  venues: { top: RankedVenue[]; knownCount: number };
  setlist: Setlist;
  versionHunter?: VersionHunter;
  jam?: Jam;
  soundboards: { soundboardPlays: number; otherPlays: number };
  clock: Clock;
  anniversaries: RankedShow[];
  persona: Persona;
}

export interface RankedArtist {
  uuid: string;
  name: string;
  plays: number;
  shows: number;
}

export interface RankedShow {
  uuid: string;
  artistName: string;
  displayDate: string;
  venueName?: string;
  venueLocation?: string;
  plays: number;
}

export interface RankedVenue {
  key: string;
  name: string;
  location?: string;
  plays: number;
  shows: number;
}

export interface TimeMachine {
  byYear: { year: number; plays: number }[];
  peakYear?: number;
  /** Mean of (play date − recording date), only for complete recording dates. */
  averageAgeYears?: number;
  oldest?: RankedShow;
}

export interface Setlist {
  /**
   * Plays per song, most first; up to ten. Matched parts count toward their
   * canonical song; tracks without normalization count under their title.
   * Songs belong to an artist, so the same title by two bands is two songs.
   */
  songs: { id: string; name: string; artistName: string; plays: number }[];
  matchedSongCount: number;
  /** Share of plays whose track the catalog has normalized. */
  coverage: number;
}

export interface VersionHunter {
  songId: string;
  songName: string;
  showCount: number;
  topShows: RankedShow[];
  moreShows: number;
  shortest?: { seconds: number; displayDate: string };
  longest?: { seconds: number; displayDate: string };
}

/** One recording of a track, with how many times it was played this year. */
export interface LongTrack {
  uuid: string;
  title: string;
  seconds: number;
  artistName: string;
  displayDate: string;
  venueName?: string;
  venueLocation?: string;
  plays: number;
}

export interface Jam {
  longest: LongTrack;
  /** Tracks over 15 minutes, most played first (ties: longer first). Up to five. */
  topLongTracks: LongTrack[];
  playsOver20Minutes: number;
}

export interface Clock {
  byHour: number[];
  byWeekday: number[];
  peakHour: number;
  peakWeekday: number;
  longestStreak: number;
}

export type PersonaTrait =
  | 'night_owl'
  | 'early_bird'
  | 'weekend_warrior'
  | 'board_purist'
  | 'time_traveler'
  | 'jam_chaser'
  | 'loyalist'
  | 'explorer'
  | 'deep_diver'
  | 'rewinder'
  | 'regular'
  | 'living_room_dj';

export interface Persona {
  /** Earned traits, strongest first (see `computePersona`), at most three. */
  traits: PersonaTrait[];
  /** The number behind every trait, earned or not, so the card can quote it. */
  measures: Record<PersonaTrait, number>;
}

const UNKNOWN_DURATION_CAP_SECONDS = 4 * 60;
const STREAK_FORGIVENESS_MS = 36 * 60 * 60 * 1000;
const SECONDS_PER_YEAR = 365.25 * 24 * 60 * 60;

export function computeRewind(year: number, input: readonly RewindPlay[]): RewindStats {
  const plays = [...input].sort((a, b) => a.playedAt.getTime() - b.playedAt.getTime());
  const topShowsAll = rankShows(plays);

  return {
    year,
    totals: {
      plays: plays.length,
      shows: topShowsAll.length,
      artists: new Set(plays.map((play) => play.artist.uuid)).size,
      estimatedSeconds: estimateListeningSeconds(plays),
    },
    topArtists: rankArtists(plays).slice(0, 5),
    topShows: topShowsAll.slice(0, 5),
    timeMachine: computeTimeMachine(plays, topShowsAll),
    venues: computeVenues(plays),
    setlist: computeSetlist(plays),
    versionHunter: computeVersionHunter(plays),
    jam: computeJam(plays),
    soundboards: {
      soundboardPlays: plays.filter((play) => play.source.isSoundboard).length,
      otherPlays: plays.filter((play) => !play.source.isSoundboard).length,
    },
    clock: computeClock(plays),
    anniversaries: computeAnniversaries(plays),
    persona: computePersona(plays),
  };
}

/**
 * Each play counts the time until the next play started, capped at the
 * track's length (4 minutes when the length is unknown). A skip after four
 * minutes counts about four minutes, listening through counts the whole track,
 * and a long pause or the last play of a session counts at most the track.
 * `plays` must be sorted by `playedAt`.
 */
export function estimateListeningSeconds(plays: readonly RewindPlay[]): number {
  return Math.round(listenedSeconds(plays).reduce((sum, seconds) => sum + seconds, 0));
}

/** The estimate above for each play, in the same order. */
function listenedSeconds(plays: readonly RewindPlay[]): number[] {
  return plays.map((play, index) => {
    const cap = play.track.durationSeconds ?? UNKNOWN_DURATION_CAP_SECONDS;
    const next = plays[index + 1];
    const gap = next
      ? Math.max(0, (next.playedAt.getTime() - play.playedAt.getTime()) / 1000)
      : Infinity;
    return Math.min(gap, cap);
  });
}

/** Ranks by plays, then by the most recent play. */
function byPlaysThenRecent<T extends { plays: number; lastPlayedAt: number }>(a: T, b: T) {
  return b.plays - a.plays || b.lastPlayedAt - a.lastPlayedAt;
}

function rankArtists(plays: readonly RewindPlay[]): RankedArtist[] {
  const artists = new Map<string, RankedArtist & { lastPlayedAt: number; showSet: Set<string> }>();
  for (const play of plays) {
    const artist = artists.get(play.artist.uuid) ?? {
      uuid: play.artist.uuid,
      name: play.artist.name,
      plays: 0,
      shows: 0,
      lastPlayedAt: 0,
      showSet: new Set<string>(),
    };
    artist.plays += 1;
    artist.showSet.add(play.show.uuid);
    artist.shows = artist.showSet.size;
    artist.lastPlayedAt = play.playedAt.getTime();
    artists.set(play.artist.uuid, artist);
  }
  return [...artists.values()]
    .sort(byPlaysThenRecent)
    .map(({ uuid, name, plays: count, shows }) => ({ uuid, name, plays: count, shows }));
}

function rankShows(plays: readonly RewindPlay[]): RankedShow[] {
  const shows = new Map<string, RankedShow & { lastPlayedAt: number }>();
  for (const play of plays) {
    const show = shows.get(play.show.uuid) ?? {
      uuid: play.show.uuid,
      artistName: play.artist.name,
      displayDate: play.show.displayDate,
      venueName: play.venue?.name,
      venueLocation: play.venue?.location,
      plays: 0,
      lastPlayedAt: 0,
    };
    show.plays += 1;
    show.lastPlayedAt = play.playedAt.getTime();
    shows.set(play.show.uuid, show);
  }
  return [...shows.values()].sort(byPlaysThenRecent).map((show) => ({
    uuid: show.uuid,
    artistName: show.artistName,
    displayDate: show.displayDate,
    venueName: show.venueName,
    venueLocation: show.venueLocation,
    plays: show.plays,
  }));
}

/** A recording date from `displayDate`; `XX` leaves the month or day unknown. */
export function parseRecordingDate(displayDate: string): {
  year?: number;
  month?: number;
  day?: number;
} {
  const [year, month, day] = displayDate.split('-').map((part) => {
    const value = Number(part);
    return Number.isInteger(value) && value > 0 ? value : undefined;
  });
  return { year, month, day };
}

function computeTimeMachine(plays: readonly RewindPlay[], shows: RankedShow[]): TimeMachine {
  const byYear = new Map<number, number>();
  let ageSecondsTotal = 0;
  let agedPlays = 0;

  for (const play of plays) {
    const recorded = parseRecordingDate(play.show.displayDate);
    if (!recorded.year) {
      continue;
    }
    byYear.set(recorded.year, (byYear.get(recorded.year) ?? 0) + 1);
    if (recorded.month && recorded.day) {
      const recordedAt = new Date(recorded.year, recorded.month - 1, recorded.day);
      ageSecondsTotal += (play.playedAt.getTime() - recordedAt.getTime()) / 1000;
      agedPlays += 1;
    }
  }

  // Every year between the first and last, so the chart's axis is to scale.
  const recorded = [...byYear.keys()];
  const years: { year: number; plays: number }[] = [];
  for (let year = Math.min(...recorded); year <= Math.max(...recorded); year++) {
    years.push({ year, plays: byYear.get(year) ?? 0 });
  }
  const peak = years.reduce<{ year: number; plays: number } | undefined>(
    (best, entry) => (!best || entry.plays > best.plays ? entry : best),
    undefined
  );
  const oldest = shows
    .filter((show) => parseRecordingDate(show.displayDate).year)
    .sort((a, b) => a.displayDate.localeCompare(b.displayDate))[0];

  return {
    byYear: years,
    peakYear: peak?.year,
    averageAgeYears: agedPlays > 0 ? ageSecondsTotal / agedPlays / SECONDS_PER_YEAR : undefined,
    oldest,
  };
}

function computeVenues(plays: readonly RewindPlay[]) {
  const venues = new Map<string, RankedVenue & { lastPlayedAt: number; showSet: Set<string> }>();
  for (const play of plays) {
    if (!play.venue) {
      continue;
    }
    const venue = venues.get(play.venue.key) ?? {
      key: play.venue.key,
      name: play.venue.canonicalName ?? play.venue.name,
      location: play.venue.location,
      plays: 0,
      shows: 0,
      lastPlayedAt: 0,
      showSet: new Set<string>(),
    };
    venue.plays += 1;
    venue.showSet.add(play.show.uuid);
    venue.shows = venue.showSet.size;
    venue.lastPlayedAt = play.playedAt.getTime();
    venues.set(play.venue.key, venue);
  }
  const top = [...venues.values()]
    .sort(byPlaysThenRecent)
    .slice(0, 5)
    .map(({ key, name, location, plays: count, shows }) => ({
      key,
      name,
      location,
      plays: count,
      shows,
    }));
  return { top, knownCount: venues.size };
}

/**
 * A track title as a song name when the catalog hasn't matched it: segue
 * marks ("Scarlet Begonias ->") come off the end.
 */
export function songNameFromTitle(title: string) {
  return title.replace(/\s*-*>+\s*$/, '').trim();
}

/**
 * Plays per song. Matched parts count toward their canonical song. A track
 * the catalog hasn't normalized counts under its own title, and joins a
 * matched song of the same name by the same band, so bands without
 * normalization still get a setlist.
 */
function computeSetlist(plays: readonly RewindPlay[]): Setlist {
  type Tally = {
    id: string;
    name: string;
    artistName: string;
    plays: number;
    lastPlayedAt: number;
  };
  const songs = new Map<string, Tally>();
  // Band and lowercased name → the song's key, so a title finds its matched song.
  const byName = new Map<string, string>();
  const nameKey = (artistUuid: string, name: string) => `${artistUuid}|${name.toLowerCase()}`;

  const count = (play: RewindPlay, key: string, name: string) => {
    const song = songs.get(key) ?? {
      id: key,
      name,
      artistName: play.artist.name,
      plays: 0,
      lastPlayedAt: 0,
    };
    song.plays += 1;
    song.lastPlayedAt = play.playedAt.getTime();
    songs.set(key, song);
  };

  for (const play of plays) {
    for (const part of play.parts) {
      if (part.songId) {
        byName.set(nameKey(play.artist.uuid, part.songName ?? ''), part.songId);
      }
    }
  }

  for (const play of plays) {
    const matched = play.parts.filter((part) => part.songId);
    if (matched.length > 0) {
      for (const part of matched) {
        count(play, part.songId!, part.songName ?? '');
      }
      continue;
    }
    if (play.normalized) {
      // Normalized but unmatched: the catalog looked and found no song.
      continue;
    }
    const name = songNameFromTitle(play.track.title);
    if (!name) {
      continue;
    }
    const key =
      byName.get(nameKey(play.artist.uuid, name)) ?? `title:${nameKey(play.artist.uuid, name)}`;
    count(play, key, songs.get(key)?.name ?? name);
  }

  const ranked = [...songs.values()].sort(byPlaysThenRecent);
  const normalized = plays.filter((play) => play.normalized).length;

  return {
    songs: ranked
      .slice(0, 10)
      .map(({ id, name, artistName, plays: count }) => ({ id, name, artistName, plays: count })),
    matchedSongCount: ranked.length,
    coverage: plays.length > 0 ? normalized / plays.length : 0,
  };
}

function computeVersionHunter(plays: readonly RewindPlay[]): VersionHunter | undefined {
  const bySong = new Map<string, { name: string; plays: RewindPlay[]; shows: Set<string> }>();
  for (const play of plays) {
    for (const part of play.parts) {
      if (!part.songId) {
        continue;
      }
      const song = bySong.get(part.songId) ?? {
        name: part.songName ?? '',
        plays: [],
        shows: new Set<string>(),
      };
      song.plays.push(play);
      song.shows.add(play.show.uuid);
      bySong.set(part.songId, song);
    }
  }

  const [songId, song] =
    [...bySong.entries()].sort((a, b) => b[1].shows.size - a[1].shows.size)[0] ?? [];
  if (!songId || !song || song.shows.size < 5) {
    return undefined;
  }

  const shows = rankShows(song.plays);
  // Version lengths only from single-song tracks, so a medley isn't "the longest".
  const versions = song.plays
    .filter((play) => play.parts.length === 1 && play.track.durationSeconds)
    .map((play) => ({ seconds: play.track.durationSeconds!, displayDate: play.show.displayDate }))
    .sort((a, b) => a.seconds - b.seconds);

  return {
    songId,
    songName: song.name,
    showCount: song.shows.size,
    topShows: shows.slice(0, 4),
    moreShows: Math.max(0, shows.length - 4),
    shortest: versions.length > 1 ? versions[0] : undefined,
    longest: versions.length > 1 ? versions[versions.length - 1] : undefined,
  };
}

const LONG_TRACK_SECONDS = 15 * 60;

function computeJam(plays: readonly RewindPlay[]): Jam | undefined {
  const tracks = new Map<string, LongTrack>();
  let playsOver20Minutes = 0;
  for (const play of plays) {
    const seconds = play.track.durationSeconds ?? 0;
    if (seconds > 20 * 60) {
      playsOver20Minutes += 1;
    }
    if (seconds <= LONG_TRACK_SECONDS) {
      continue;
    }
    const track = tracks.get(play.track.uuid) ?? {
      uuid: play.track.uuid,
      title: play.track.title,
      seconds,
      artistName: play.artist.name,
      displayDate: play.show.displayDate,
      venueName: play.venue?.name,
      venueLocation: play.venue?.location,
      plays: 0,
    };
    track.plays += 1;
    tracks.set(play.track.uuid, track);
  }

  const all = [...tracks.values()];
  const longest = [...all].sort((a, b) => b.seconds - a.seconds)[0];
  if (!longest) {
    return undefined;
  }
  return {
    longest,
    topLongTracks: all.sort((a, b) => b.plays - a.plays || b.seconds - a.seconds).slice(0, 5),
    playsOver20Minutes,
  };
}

function computeClock(plays: readonly RewindPlay[]): Clock {
  const byHour = new Array<number>(24).fill(0);
  const byWeekday = new Array<number>(7).fill(0);
  for (const play of plays) {
    byHour[play.playedAt.getHours()] += 1;
    byWeekday[play.playedAt.getDay()] += 1;
  }
  return {
    byHour,
    byWeekday,
    peakHour: indexOfMax(byHour),
    peakWeekday: indexOfMax(byWeekday),
    longestStreak: longestStreak(plays),
  };
}

function indexOfMax(values: number[]) {
  return values.reduce((best, value, index) => (value > values[best] ? index : best), 0);
}

/** Days since an arbitrary epoch for the local calendar day, unaffected by DST. */
function localDayNumber(date: Date) {
  return Math.round(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000);
}

/**
 * The longest run of calendar days with a play, in the device's time zone. A
 * single missing day doesn't break the run when the plays on either side are
 * under 36 hours apart, and the forgiven day counts toward its length.
 * `plays` must be sorted by `playedAt`.
 */
export function longestStreak(plays: readonly RewindPlay[]): number {
  const days: { day: number; first: number; last: number }[] = [];
  for (const play of plays) {
    const day = localDayNumber(play.playedAt);
    const time = play.playedAt.getTime();
    const current = days[days.length - 1];
    if (current?.day === day) {
      current.last = time;
    } else {
      days.push({ day, first: time, last: time });
    }
  }

  let best = 0;
  let run = 0;
  for (let index = 0; index < days.length; index++) {
    const previous = days[index - 1];
    const gapDays = previous ? days[index].day - previous.day : Infinity;
    if (gapDays === 1) {
      run += 1;
    } else if (gapDays === 2 && days[index].first - previous.last < STREAK_FORGIVENESS_MS) {
      run += 2;
    } else {
      run = 1;
    }
    best = Math.max(best, run);
  }
  return best;
}

/** Distinct shows played on the calendar day of their anniversary, most played first. */
function computeAnniversaries(plays: readonly RewindPlay[]): RankedShow[] {
  const matching = plays.filter((play) => {
    const recorded = parseRecordingDate(play.show.displayDate);
    return (
      recorded.year !== undefined &&
      recorded.month === play.playedAt.getMonth() + 1 &&
      recorded.day === play.playedAt.getDate() &&
      recorded.year < play.playedAt.getFullYear()
    );
  });
  return rankShows(matching);
}

/**
 * The number each trait is judged on, and the least that earns it. Shares
 * are of plays unless noted; hours are the device's.
 */
export const PERSONA_THRESHOLDS: Record<PersonaTrait, number> = {
  night_owl: 0.6, // plays started 9 PM to 4 AM
  early_bird: 0.4, // plays started 5 AM to 10 AM
  weekend_warrior: 0.6, // plays on Saturday or Sunday
  board_purist: 0.7, // soundboard plays
  time_traveler: 0.5, // plays of recordings 40 or more years old
  jam_chaser: 0.25, // share of listening time in tracks over 15 minutes
  loyalist: 0.8, // plays of the top artist
  explorer: 10, // different artists
  deep_diver: 100, // different shows
  rewinder: 5, // different days the most-revisited show was played
  regular: 14, // longest streak of days with a play
  living_room_dj: 0.3, // plays sent to Sonos
};

export const PERSONA_TRAITS = Object.keys(PERSONA_THRESHOLDS) as PersonaTrait[];

/**
 * A listener earns every trait whose measure meets its threshold. Earned
 * traits are ranked by how far past the threshold they are (measure ÷
 * threshold), so the badge names what stands out most about this listener
 * rather than whichever trait is listed first.
 */
function computePersona(plays: readonly RewindPlay[]): Persona {
  const measures = personaMeasures(plays);
  const strength = (trait: PersonaTrait) => measures[trait] / PERSONA_THRESHOLDS[trait];
  const traits = PERSONA_TRAITS.filter((trait) => strength(trait) >= 1)
    .sort((a, b) => strength(b) - strength(a))
    .slice(0, 3);

  return { traits, measures };
}

function personaMeasures(plays: readonly RewindPlay[]): Record<PersonaTrait, number> {
  const share = (predicate: (play: RewindPlay) => boolean) =>
    plays.length === 0 ? 0 : plays.filter(predicate).length / plays.length;
  const hour = (play: RewindPlay) => play.playedAt.getHours();

  const seconds = listenedSeconds(plays);
  const totalSeconds = seconds.reduce((sum, value) => sum + value, 0);
  const longTrackSeconds = seconds.reduce(
    (sum, value, index) =>
      (plays[index].track.durationSeconds ?? 0) > LONG_TRACK_SECONDS ? sum + value : sum,
    0
  );

  const artistPlays = countBy(plays, (play) => play.artist.uuid);
  const showDays = new Map<string, Set<string>>();
  for (const play of plays) {
    const days = showDays.get(play.show.uuid) ?? new Set<string>();
    days.add(play.playedAt.toDateString());
    showDays.set(play.show.uuid, days);
  }

  return {
    night_owl: share((play) => hour(play) >= 21 || hour(play) < 4),
    early_bird: share((play) => hour(play) >= 5 && hour(play) < 10),
    weekend_warrior: share((play) => [0, 6].includes(play.playedAt.getDay())),
    board_purist: share((play) => play.source.isSoundboard),
    time_traveler: share((play) => {
      const year = parseRecordingDate(play.show.displayDate).year;
      return year !== undefined && play.playedAt.getFullYear() - year >= 40;
    }),
    jam_chaser: totalSeconds === 0 ? 0 : longTrackSeconds / totalSeconds,
    loyalist: plays.length === 0 ? 0 : Math.max(0, ...artistPlays.values()) / plays.length,
    explorer: artistPlays.size,
    deep_diver: showDays.size,
    rewinder: Math.max(0, ...[...showDays.values()].map((days) => days.size)),
    regular: longestStreak(plays),
    living_room_dj: share((play) => play.isSonos),
  };
}

function countBy<T>(items: readonly T[], key: (item: T) => string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const item of items) {
    counts.set(key(item), (counts.get(key(item)) ?? 0) + 1);
  }
  return counts;
}
