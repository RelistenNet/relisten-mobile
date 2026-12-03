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
  /** Plays per canonical song, one per matched part, most first. Up to eight. */
  songs: { id: string; name: string; plays: number }[];
  matchedSongCount: number;
  /** The most common catalog segue between two matched parts of one track. */
  segue?: { from: string; to: string; plays: number };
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

export interface Jam {
  longest: {
    title: string;
    seconds: number;
    artistName: string;
    displayDate: string;
    venueName?: string;
    venueLocation?: string;
    /** How many times this exact track was played. */
    plays: number;
  };
  playsOver20Minutes: number;
}

export interface Clock {
  byHour: number[];
  byWeekday: number[];
  peakHour: number;
  peakWeekday: number;
  longestStreak: number;
}

export type PersonaTrait = 'night_owl' | 'board_purist' | 'time_traveler' | 'regular';

export interface Persona {
  traits: PersonaTrait[];
  /** Shares of plays, 0–1, behind each trait, so the card can quote them. */
  nightShare: number;
  soundboardShare: number;
  oldRecordingShare: number;
  longestStreak: number;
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
  let total = 0;
  for (let index = 0; index < plays.length; index++) {
    const cap = plays[index].track.durationSeconds ?? UNKNOWN_DURATION_CAP_SECONDS;
    const next = plays[index + 1];
    const gap = next
      ? Math.max(0, (next.playedAt.getTime() - plays[index].playedAt.getTime()) / 1000)
      : Infinity;
    total += Math.min(gap, cap);
  }
  return Math.round(total);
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
      name: play.venue.name,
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

function computeSetlist(plays: readonly RewindPlay[]): Setlist {
  const songs = new Map<
    string,
    { id: string; name: string; plays: number; lastPlayedAt: number }
  >();
  const segues = new Map<string, { from: string; to: string; plays: number }>();

  for (const play of plays) {
    const parts = [...play.parts].sort((a, b) => a.ordinal - b.ordinal);
    for (const part of parts) {
      if (!part.songId) {
        continue;
      }
      const song = songs.get(part.songId) ?? {
        id: part.songId,
        name: part.songName ?? '',
        plays: 0,
        lastPlayedAt: 0,
      };
      song.plays += 1;
      song.lastPlayedAt = play.playedAt.getTime();
      songs.set(part.songId, song);
    }

    // Only adjacent parts: an unmatched part in between breaks the pair.
    for (let index = 0; index + 1 < parts.length; index++) {
      const from = parts[index];
      const to = parts[index + 1];
      if (!from.segueAfter || !from.songId || !to.songId) {
        continue;
      }
      const key = `${from.songId}>${to.songId}`;
      const segue = segues.get(key) ?? {
        from: from.songName ?? '',
        to: to.songName ?? '',
        plays: 0,
      };
      segue.plays += 1;
      segues.set(key, segue);
    }
  }

  const ranked = [...songs.values()].sort(byPlaysThenRecent);
  const segue = [...segues.values()].sort((a, b) => b.plays - a.plays)[0];
  const normalized = plays.filter((play) => play.normalized).length;

  return {
    songs: ranked.slice(0, 8).map(({ id, name, plays: count }) => ({ id, name, plays: count })),
    matchedSongCount: ranked.length,
    segue,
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

function computeJam(plays: readonly RewindPlay[]): Jam | undefined {
  let longest: RewindPlay | undefined;
  let playsOver20Minutes = 0;
  for (const play of plays) {
    const seconds = play.track.durationSeconds ?? 0;
    if (seconds > 20 * 60) {
      playsOver20Minutes += 1;
    }
    if (seconds > (longest?.track.durationSeconds ?? 0)) {
      longest = play;
    }
  }
  if (!longest || (longest.track.durationSeconds ?? 0) <= 15 * 60) {
    return undefined;
  }
  return {
    longest: {
      title: longest.track.title,
      seconds: longest.track.durationSeconds!,
      artistName: longest.artist.name,
      displayDate: longest.show.displayDate,
      venueName: longest.venue?.name,
      venueLocation: longest.venue?.location,
      plays: plays.filter((play) => play.track.uuid === longest!.track.uuid).length,
    },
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

function computePersona(plays: readonly RewindPlay[]): Persona {
  const share = (predicate: (play: RewindPlay) => boolean) =>
    plays.length === 0 ? 0 : plays.filter(predicate).length / plays.length;

  const nightShare = share(
    (play) => play.playedAt.getHours() >= 21 || play.playedAt.getHours() < 4
  );
  const soundboardShare = share((play) => play.source.isSoundboard);
  const oldRecordingShare = share((play) => {
    const year = parseRecordingDate(play.show.displayDate).year;
    return year !== undefined && play.playedAt.getFullYear() - year >= 40;
  });
  const streak = longestStreak(plays);

  const traits: PersonaTrait[] = [];
  if (nightShare >= 0.6) {
    traits.push('night_owl');
  }
  if (soundboardShare >= 0.7) {
    traits.push('board_purist');
  }
  if (oldRecordingShare >= 0.5) {
    traits.push('time_traveler');
  }
  if (streak >= 14) {
    traits.push('regular');
  }

  return {
    traits: traits.slice(0, 3),
    nightShare,
    soundboardShare,
    oldRecordingShare,
    longestStreak: streak,
  };
}
