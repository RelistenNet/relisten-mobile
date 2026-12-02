/**
 * Measures how long each play was actually heard, for `listenedSeconds` on
 * history rows. A playhead maximum can't do it: a seek forward would inflate
 * it, and replaying a passage adds listening without raising it.
 *
 * The player feeds every confirmed progress sample. While playing, the
 * difference between consecutive samples is listening. A difference that is
 * negative, or larger than the wall-clock time between the samples (plus a
 * second), is a seek and adds nothing. Pauses and stalls add nothing because no
 * samples arrive.
 *
 * Listening goes into the open `ListeningToken`, which starts with the
 * occurrence, so time before the play qualified is included. When the play
 * qualifies, the history reporter binds the token to the new row and the token
 * writes its total there. A second qualification within one occurrence (seeking
 * back below the threshold and crossing it again) gets a fresh token, as does a
 * restart at the beginning (Repeat One, or Previous restarting the track).
 */
export class ListeningMeter {
  private token = new ListeningToken();
  private last: { identifier: string; elapsed: number; at: number } | undefined;

  sample(identifier: string, elapsed: number, playing: boolean, now = Date.now()) {
    const last = this.last;
    this.last = { identifier, elapsed, at: now };
    if (!last) {
      return;
    }
    if (last.identifier !== identifier) {
      this.startOccurrence();
      return;
    }
    if (elapsed < last.elapsed && elapsed < RESTART_WITHIN_SECONDS) {
      this.startOccurrence();
      return;
    }
    if (!playing) {
      return;
    }

    const delta = elapsed - last.elapsed;
    const wallSeconds = (now - last.at) / 1000;
    if (delta >= 0 && delta <= wallSeconds + SEEK_TOLERANCE_SECONDS) {
      this.token.add(delta, now);
    }
  }

  /** The token for a play that just qualified, for the history reporter to bind. */
  qualified(): ListeningToken {
    if (this.token.isBound) {
      this.token.checkpoint();
      this.token = new ListeningToken();
    }
    return this.token;
  }

  /** Writes the running total now: on pause, stop and app backgrounding. */
  checkpoint() {
    this.token.checkpoint();
  }

  private startOccurrence() {
    this.token.checkpoint();
    this.token = new ListeningToken();
  }
}

/**
 * The listening for one play. Until a history row binds it, seconds only
 * accumulate. Once bound, the total is written at once, then at most every 30
 * seconds while listening continues, and at every checkpoint.
 */
export class ListeningToken {
  private seconds = 0;
  private write: ((seconds: number) => void) | undefined;
  private lastWriteAt = 0;

  get isBound() {
    return this.write !== undefined;
  }

  get total() {
    return this.seconds;
  }

  bind(write: (seconds: number) => void, now = Date.now()) {
    this.write = write;
    this.flush(now);
  }

  add(seconds: number, now = Date.now()) {
    this.seconds += seconds;
    if (this.write && now - this.lastWriteAt >= WRITE_EVERY_MS) {
      this.flush(now);
    }
  }

  checkpoint(now = Date.now()) {
    if (this.write) {
      this.flush(now);
    }
  }

  private flush(now: number) {
    this.lastWriteAt = now;
    this.write?.(this.seconds);
  }
}

// Jumping back to within this many seconds of the start is a new occurrence.
const RESTART_WITHIN_SECONDS = 5;
// Progress may run slightly ahead of the wall clock between samples.
const SEEK_TOLERANCE_SECONDS = 1;
const WRITE_EVERY_MS = 30 * 1000;
