/** Each occurrence carries its own bounds, even for repeated tracks. */
export type TrackToAdd = string | { trackId: string; startMs?: number; endMs?: number };

export const trackIdOf = (track: TrackToAdd) => (typeof track === 'string' ? track : track.trackId);

// Typed track IDs never contain commas or colons. Keep the sheet's route
// compact for long queues, including the common case of whole tracks.
export function encodePlaylistTracks(tracks: TrackToAdd[]) {
  return tracks
    .map((track) => {
      if (typeof track === 'string') return track;
      const { trackId, startMs, endMs } = track;
      return startMs == null && endMs == null ? trackId : [trackId, startMs, endMs].join(':');
    })
    .join(',');
}

export function decodePlaylistTracks(value: string): TrackToAdd[] {
  return value
    .split(',')
    .filter(Boolean)
    .map((item) => {
      const [trackId, start, end] = item.split(':');
      if (!start && !end) return trackId;
      const ms = (text: string) =>
        text && /^\d+$/.test(text) && Number(text) <= 2147483647 ? Number(text) : undefined;
      return { trackId, startMs: ms(start), endMs: ms(end) };
    });
}

/**
 * Removes tracks from groups of linked track IDs. A group is split where a
 * track was dropped: the tracks around it never played back to back, so they
 * must not stay linked. Empty groups are left out.
 */
export function withoutTracks(
  groups: readonly TrackToAdd[][],
  drop: ReadonlySet<string>
): TrackToAdd[][] {
  const kept: TrackToAdd[][] = [];

  for (const group of groups) {
    let run: TrackToAdd[] = [];
    for (const track of group) {
      if (!drop.has(trackIdOf(track))) {
        run.push(track);
        continue;
      }
      if (run.length > 0) {
        kept.push(run);
      }
      run = [];
    }
    if (run.length > 0) {
      kept.push(run);
    }
  }

  return kept;
}
