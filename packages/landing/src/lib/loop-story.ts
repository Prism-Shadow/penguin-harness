/**
 * The RSI Loop's stage (sections/rsi-loop/) as numbers alone: where the penguin is on its ring for
 * every point of the scroll, and how far the job beside it has come. A ring of five stops, a
 * first try, a score, an improvement, a retest and the question whether it did better, and then
 * home, where the next job starts.
 *
 * All of it runs while the page renders or scrolls, so any number in gives a sound one out.
 */

/** Stops on the ring, clockwise from the top. */
export const STOPS = 5;

/** What the job has reached, in the order it happens; each holds from its own point on. */
export const BEATS = [
  "try",
  "score",
  "score",
  "score",
  "score",
  "improve",
  "retest",
  "marks",
  "marks",
  "marks",
  "marks",
  "better",
] as const;
export const ALL_BEATS = BEATS.length;

/** The scroll at which the penguin reaches each stop, and then the top again. */
const REACH = [0.09, 0.25, 0.49, 0.64, 0.87, 0.98];
/** And at which it flies on, once everything that happens at the stop has happened. */
const LEAVE = [0.15, 0.39, 0.56, 0.8, 0.92];

/** The scroll at which each beat happens. A stop's beats begin as the penguin reaches it. */
const AT = [
  REACH[0]!,
  ...[0, 1, 2, 3].map((i) => REACH[1]! + i * 0.03),
  REACH[2]!,
  REACH[3]!,
  ...[0, 1, 2, 3].map((i) => REACH[3]! + 0.04 + i * 0.03),
  REACH[4]!,
];

const clamp = (value: number) => (value > 0 ? Math.min(value, 1) : 0);
const ease = (t: number) => t * t * (3 - 2 * t);

/** How many beats have happened at `progress` (0 to 1 over the pinned stretch). */
export function beatsAt(progress: number): number {
  const p = clamp(progress);
  return AT.filter((at) => at <= p).length;
}

/** The stop the penguin has reached last; -1 before the first. */
export function stopAt(progress: number): number {
  const p = clamp(progress);
  return Math.min(REACH.filter((at) => at <= p).length, STOPS) - 1;
}

/** The penguin's way round, in turns from the top: 0 at the start, 1 back home. */
export function turnAt(progress: number): number {
  const p = clamp(progress);
  for (let i = 0; i < LEAVE.length; i++) {
    const leave = LEAVE[i]!;
    const reach = REACH[i + 1]!;
    if (p <= leave) return i / STOPS;
    if (p < reach) return (i + ease((p - leave) / (reach - leave))) / STOPS;
  }
  return p < REACH.at(-1)! ? 0 : 1;
}

/**
 * Where the page's scroll has the stage, as one number: from -1, its top at the bottom of the
 * screen, to 0, in place under the navigation bar (`bar` px), to 1, all of its track gone by.
 */
export function staged(
  { top, height }: { top: number; height: number },
  screen: number,
  bar: number,
): number {
  const view = Math.max(1, screen - bar);
  if (top > bar) return -clamp((top - bar) / view);
  return clamp((bar - top) / Math.max(1, height - view));
}

/** The ring opens as the stage comes to rest. */
export const openAt = (scroll: number) => clamp((scroll + 0.1) / 0.18);

/**
 * The ring before it opens: the flat, tilted orbit of the logo, just high enough that the penguin
 * on it is clear of the name in the middle.
 */
const ORBIT = { tilt: -0.4, flat: 0.58 };

export interface Pose {
  x: number;
  y: number;
}

/**
 * A point of the ring, `turn` from its top, in units of its radius. `open` goes from 0, the logo's
 * orbit, to 1, the round loop.
 */
export function onRing(turn: number, open: number): Pose {
  const o = ease(clamp(open));
  const angle = turn * 2 * Math.PI;
  const x = Math.sin(angle);
  const y = -Math.cos(angle) * (ORBIT.flat + (1 - ORBIT.flat) * o);
  const tilt = ORBIT.tilt * (1 - o);
  return {
    x: x * Math.cos(tilt) - y * Math.sin(tilt),
    y: x * Math.sin(tilt) + y * Math.cos(tilt),
  };
}

/** The ring itself at the same moment, as a CSS transform of a circle. */
export function ringTransform(open: number): string {
  const o = ease(clamp(open));
  return `rotate(${ORBIT.tilt * (1 - o)}rad) scaleY(${ORBIT.flat + (1 - ORBIT.flat) * o})`;
}

/**
 * How the penguin holds itself there: it looks where it flies, so along the bottom it faces left,
 * and it turns round by narrowing, like a bird in a bend.
 */
export function flightPose(turn: number): { face: number; bank: number } {
  const angle = turn * 2 * Math.PI;
  const along = Math.cos(angle);
  const face = Math.max(-1, Math.min(1, along * 3.4));
  return {
    face: Math.abs(face) < 0.08 ? 0.08 : face,
    bank: Math.sin(angle) * 24 * Math.sign(face),
  };
}
