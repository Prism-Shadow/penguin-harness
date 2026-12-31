/**
 * The RSI Loop's stage (sections/rsi-loop/) as numbers alone: how far the job has come for every
 * point of the scroll, and where the penguin is on its orbit round it. Five stops, a first try, a
 * score, an improvement, a retest and the question whether it did better, and then home, where the
 * next job starts.
 *
 * All of it runs while the page renders or scrolls, so any number in gives a sound one out.
 */

/** Stops on the way round. */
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

/** The stop at which the last of `beats` happened; -1 before the first. */
export function stopOf(beats: number): number {
  const last = BEATS[beats - 1];
  if (last === undefined) return -1;
  return ["try", "score", "improve", "retest", "better"].indexOf(
    last === "marks" ? "retest" : last,
  );
}

/** The scroll at which the penguin reaches each stop, and then the start again. */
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

/** The penguin's way round, in turns: 0 at the start, 1 back home. */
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

/** The orbit opens as the stage comes to rest. */
export const openAt = (scroll: number) => clamp((scroll + 0.12) / 0.2);

/**
 * The orbit lies flat on the ice round the cards, so it is seen from the side: an ellipse, wide 2
 * and high 2 * FLAT, in units of its half width. Its angles are the screen's, 0 right, 90 in front,
 * 180 left. The penguin lands on the right, where the way down from the hero is clear of text,
 * flies in front of the cards to the left and behind them back to the right. The stops lie where
 * it is clear of what happens there.
 */
export const FLAT = 0.24;
export const STOP_ANGLES = [20, 92, 158, 238, 350, 380] as const;

const clampSide = (value: number) => Math.max(-1, Math.min(1, value));
const rad = (degrees: number) => (degrees * Math.PI) / 180;

/** The angle at a turn, in degrees. */
export function angleAt(turn: number): number {
  const at = clamp(turn) * STOPS;
  const i = Math.min(Math.floor(at), STOPS - 1);
  const from = STOP_ANGLES[i]!;
  return from + (STOP_ANGLES[i + 1]! - from) * (at - i);
}

export interface Point {
  x: number;
  y: number;
}

export const onOrbit = (degrees: number): Point => ({
  x: Math.cos(rad(degrees)),
  y: Math.sin(rad(degrees)) * FLAT,
});

/** Where the penguin waits, and lands. */
export const PERCH = onOrbit(STOP_ANGLES[0]);

export interface Pose extends Point {
  /** 1 looks right, -1 left; in between it turns round, narrow as a bird in a bend. */
  face: number;
  /** Its lean, in degrees. */
  bank: number;
  /** Nearer is larger. */
  scale: number;
  /** Whether it flies in front of the cards. */
  front: boolean;
}

export function poseAt(turn: number): Pose {
  const angle = angleAt(turn);
  const depth = Math.sin(rad(angle));
  const [first, last] = [clamp(clamp(turn) * STOPS), clamp(turn) * STOPS - (STOPS - 1)];
  // It lands, and comes home, flying right as the logo does, and turns round as it sets off.
  const side =
    last > 0 ? 1 : first < 1 ? 1 - 2 * ease(clamp(first / 0.3)) : clampSide(-depth * 3.2);
  return {
    ...onOrbit(angle),
    face: Math.abs(side) < 0.1 ? 0.1 : side,
    bank: Math.cos(rad(angle)) * -10 * clampSide(depth * 3.2),
    scale: 1 + 0.18 * depth,
    front: depth >= 0,
  };
}

/** How much of the way from each stop to the next is flown, 0 to 1 each. */
export const legsAt = (turn: number): number[] =>
  Array.from({ length: STOPS }, (_, leg) => clamp(clamp(turn) * STOPS - leg));

/**
 * The orbit's band from one angle to another, as a closed path in the same units: thick in
 * front, thin behind. Both angles lie on the same side of it.
 */
export function band(from: number, to: number): string {
  const inner = (degrees: number): Point => ({
    x: Math.cos(rad(degrees)) * 0.984,
    y: Math.sin(rad(degrees)) * (FLAT - 0.025) - 0.009,
  });
  const at = ({ x, y }: Point) => `${x.toFixed(4)} ${y.toFixed(4)}`;
  const steps = Math.max(1, Math.ceil(Math.abs(from - to) / 6));
  const angles = Array.from({ length: steps + 1 }, (_, i) => from + ((to - from) * i) / steps);
  const there = angles.map((angle) => at(onOrbit(angle)));
  const back = [...angles].reverse().map((angle) => at(inner(angle)));
  return `M${[...there, ...back].join("L")}Z`;
}
