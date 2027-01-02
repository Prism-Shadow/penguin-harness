/**
 * One round of the loop as a function of time: where the Agent is on its road, and how far the
 * work at each of the three platforms has come. Round follows round without an end.
 */
import { clamp, mix, smooth } from "../../lib/space";
import type { Name } from "./plan";

/** One round, seconds. */
export const ROUND = 12.6;

/** From `from` to `to`, 0 to 1. */
const over = (t: number, from: number, to: number) => smooth(clamp((t - from) / (to - from)));
/** Up in the first span, and down again in the second. */
const during = (t: number, a: number, b: number, c: number, d: number) =>
  Math.min(over(t, a, b), 1 - over(t, c, d));

export interface Moment {
  /** On which stretch of the road the Agent is (0 from Explore to Review, and so on), how far. */
  leg: 0 | 1 | 2;
  way: number;
  /** How much each platform is at work. */
  heat: Record<Name, number>;
  /** What the sources have given so far, and the share of it the Agent still carries. */
  dug: number;
  /** How far the Traces are read, and the failed marks have run together. */
  read: number;
  joined: number;
  /** The cause: with the Agent, and then inside it. */
  carried: number;
  taken: number;
  /** How many of the cases have run again, whether the gate is open, and the Agent has grown. */
  rerun: number;
  gate: number;
  grown: number;
}

export function momentAt(t: number): Moment {
  const legs = [over(t, 3.1, 4.1), over(t, 7.2, 8.2), over(t, 10.7, 12.6)] as const;
  const leg = legs[1] === 0 ? 0 : legs[2] === 0 ? 1 : 2;
  return {
    leg,
    way: legs[leg],
    heat: {
      explore: Math.max(1 - over(t, 3, 3.6), over(t, 12.2, 12.6)),
      review: during(t, 3.8, 4.3, 7.1, 7.7),
      evolve: during(t, 7.9, 8.4, 10.8, 11.4),
    },
    dug: clamp(t / 3),
    read: clamp((t - 4.2) / 1.9),
    joined: over(t, 5.9, 6.9),
    carried: during(t, 6.95, 7.15, 8.4, 8.9),
    taken: over(t, 8.4, 9),
    rerun: clamp((t - 9) / 1.1),
    gate: during(t, 10.1, 10.5, 11.7, 12.2),
    grown: over(t, 10, 10.6),
  };
}

/** The moments whose pictures say most: one at each platform. */
export const STILLS: Record<Name, number> = { explore: 2, review: 6.85, evolve: 10.68 };
export { clamp, mix, smooth };
