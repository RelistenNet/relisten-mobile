import { describe, expect, it } from 'vitest';
import { ListeningMeter } from '@/relisten/history/listening_meter';

/** Plays `seconds` of one track in one-second progress samples, starting at `from`. */
function play(
  meter: ListeningMeter,
  clock: { now: number },
  track: string,
  from: number,
  seconds: number
) {
  for (let elapsed = from; elapsed <= from + seconds; elapsed++) {
    meter.sample(track, elapsed, true, clock.now);
    clock.now += 1000;
  }
}

describe('ListeningMeter', () => {
  it('counts time heard, not a seek forward, and counts a replayed passage again', () => {
    const meter = new ListeningMeter();
    const clock = { now: 0 };
    const written: number[] = [];

    play(meter, clock, 'a', 0, 100); // 100 s heard
    play(meter, clock, 'a', 400, 100); // seek forward to 400, then 100 s heard
    play(meter, clock, 'a', 350, 60); // seek back 150 s and replay 60 s
    meter.qualified().bind((seconds) => written.push(seconds), clock.now);

    expect(written).toEqual([260]);
  });

  it('adds nothing while paused, even for a seek made while paused', () => {
    const meter = new ListeningMeter();
    const clock = { now: 0 };
    const token = meter.qualified();
    play(meter, clock, 'a', 0, 30);
    clock.now += 600_000;
    meter.sample('a', 150, false, clock.now);
    play(meter, clock, 'a', 150, 10);

    expect(token.total).toBe(40);
  });

  it('gives each Repeat One loop its own seconds', () => {
    const meter = new ListeningMeter();
    const clock = { now: 0 };
    const rows: number[][] = [[], []];

    play(meter, clock, 'a', 0, 200);
    meter.qualified().bind((seconds) => rows[0].push(seconds), clock.now);
    play(meter, clock, 'a', 201, 99); // to the end
    play(meter, clock, 'a', 0, 200); // the loop starts over
    meter.qualified().bind((seconds) => rows[1].push(seconds), clock.now);
    meter.checkpoint();

    expect(rows[0].at(-1)).toBe(300);
    expect(rows[1].at(-1)).toBe(200);
  });

  it('writes a bound total every 30 seconds and at checkpoints', () => {
    const meter = new ListeningMeter();
    const clock = { now: 0 };
    const written: number[] = [];
    meter.qualified().bind((seconds) => written.push(seconds), clock.now);

    play(meter, clock, 'a', 0, 65);
    meter.checkpoint();

    expect(written).toEqual([0, 30, 60, 65]);
  });

  it('starts over on a new track, writing the last total of the one before', () => {
    const meter = new ListeningMeter();
    const clock = { now: 0 };
    const written: number[] = [];
    meter.qualified().bind((seconds) => written.push(seconds), clock.now);
    play(meter, clock, 'a', 0, 20);

    play(meter, clock, 'b', 0, 5);

    expect(written.at(-1)).toBe(20);
    expect(meter.qualified().total).toBe(5);
  });
});
