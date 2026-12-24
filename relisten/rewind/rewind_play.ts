/**
 * One history row as Rewind sees it: plain data copied out of Realm, so the
 * stats are a pure function of an array and a run can't change under them.
 */
export interface RewindPlay {
  /** When playback of the track started (`playbackStartedAt`). */
  playedAt: Date;
  isSonos: boolean;
  artist: { uuid: string; name: string };
  /** `displayDate` is the recording date as text, e.g. '1977-05-08' or '1970-03-XX'. */
  show: { uuid: string; displayDate: string };
  source: { uuid: string; isSoundboard: boolean };
  track: { uuid: string; title: string; durationSeconds?: number };
  /**
   * Canonical venue ID when the catalog has one, else the imported venue's
   * UUID. `location` is "City, Region" when known.
   */
  venue?: { key: string; name: string; canonicalName?: string; location?: string };
  /** Whether the catalog has normalized this track at all, matched or not. */
  normalized: boolean;
  /** The track's parts in order. Matched parts carry the canonical song as resolved now. */
  parts: RewindPart[];
}

export interface RewindPart {
  ordinal: number;
  songId?: string;
  songName?: string;
}
