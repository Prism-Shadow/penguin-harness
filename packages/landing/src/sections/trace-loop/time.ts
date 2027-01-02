/**
 * One round of the loop as a function of time: where the Agent is on its way, and how far the
 * work at each of the three platforms has come. Round follows round without an end.
 */
import { clamp, smooth } from "../../lib/easing";
import type { Name } from "./plan";

/** One round, seconds. */
export const ROUND = 13;

/** From `from` to `to`, 0 to 1. */
const over = (t: number, from: number, to: number) => smooth((t - from) / (to - from));
/** Up in the first span, and down again in the second. */
const during = (t: number, a: number, b: number, c: number, d: number) =>
  Math.min(over(t, a, b), 1 - over(t, c, d));

export interface Moment {
  /** Whether this round's change scores higher; the gate opens for nothing else. */
  higher: boolean;
  /** On which stretch the Agent is (0 from Explore to Review, and so on), and how far. */
  leg: 0 | 1 | 2;
  way: number;
  /** How far it has stepped up to a gate that stays shut. */
  ahead: number;
  /** How much each platform is at work. */
  heat: Record<Name, number>;
  /** The grains of light the sources gave, as long as the Agent carries them. */
  grains: number;
  /** Its helpers are out; how long they have been reading, seconds; the failed marks' way together. */
  out: number;
  reading: number;
  joined: number;
  /** The one cause: with the Agent, inside it, and mended. */
  cause: number;
  taken: number;
  mended: number;
  /** The cases that have run again, as a share; the gate; the Agent's new form. */
  rerun: number;
  gate: number;
  grown: number;
}

export function momentAt(t: number, higher = true): Moment {
  const legs = [over(t, 2.4, 3.4), over(t, 6.6, 7.6), over(t, 10.7, ROUND)] as const;
  const leg = legs[1] === 0 ? 0 : legs[2] === 0 ? 1 : 2;
  return {
    higher,
    leg,
    way: legs[leg],
    ahead: higher ? 0 : over(t, 9.6, 10.1),
    heat: {
      explore: Math.max(1 - over(t, 2.3, 2.9), over(t, 12.5, ROUND)),
      review: during(t, 3.1, 3.6, 6.6, 7.1),
      evolve: during(t, 7.3, 7.8, 10.8, 11.4),
    },
    grains: during(t, 0.8, 2.2, 3.4, 3.9),
    out: during(t, 3.4, 4, 6.1, 6.6),
    reading: clamp(t - 3.9, 0, 1.9),
    joined: over(t, 5.3, 6.1),
    cause: higher ? during(t, 6.1, 6.3, 9.8, 10.3) : during(t, 6.1, 6.3, 10.7, 11.4),
    taken: over(t, 7.7, 8.2),
    mended: higher ? over(t, 8.9, 9.6) : 0,
    rerun: clamp((t - 8.2) / 1.3),
    gate: higher ? during(t, 9.6, 10.05, 11.7, 12.2) : 0,
    grown: higher ? over(t, 9.8, 10.7) : 0,
  };
}

/** Every fourth round, beginning with the third, the change does not score higher. */
export const scoresHigher = (round: number) => round % 4 !== 2;

/** The moments whose pictures say most: one at each platform. */
export const STILLS: Readonly<Record<Name, number>> = { explore: 1.8, review: 6.1, evolve: 10.7 };

export interface Clock {
  /** Seconds into the round, which round it is, and the version it began with. */
  t: number;
  round: number;
  version: number;
  /** Seconds the picture has moved at all: breath goes on where the loop is held. */
  time: number;
  /** How fast the loop runs: 1 is its own pace. */
  pace: number;
}

export const startClock = (): Clock => ({ t: 0, round: 0, version: 1, time: 0, pace: 1 });

/** `seconds` later. With a platform to `hold`, the loop hurries there and waits. */
export function advance(clock: Clock, seconds: number, hold: Name | null): Clock {
  let { t, round, version } = clock;
  const time = clock.time + seconds;
  const stop = hold && STILLS[hold];
  if (stop !== null && t === stop) return { ...clock, time, pace: 0 };
  const aim = stop === null ? 1 : 2.6;
  const pace = clock.pace + (aim - clock.pace) * (1 - Math.exp(-seconds * 5));
  const before = t;
  t += seconds * pace;
  if (stop !== null && before < stop && t >= stop) t = stop;
  if (t >= ROUND) {
    t -= ROUND;
    if (scoresHigher(round)) version += 1;
    round += 1;
  }
  return { t, round, version, time, pace };
}
