/**
 * The track of the RSI Loop picture (sections/rsi-loop.tsx), as geometry alone: one closed way
 * through the four steps to the gate, and from there back to the first step by one of two lanes,
 * one for a version that did better and one for a version that did not. Wide, the steps run across
 * the top; narrow, down the left side. All positions are px in the box the picture is drawn in.
 *
 * Every width gets a whole track, never an error: a page still loading its styles can measure any
 * width at all, and this runs while it renders. Below the least width a track fits in, it keeps
 * that one and reaches past its box until the next measure.
 */
export interface Point {
  x: number;
  y: number;
}

/** The least widths the four steps, their words and the round corners fit in. */
const LEAST = { wide: 600, narrow: 240 };

/** A corner is rounded by `r`, or less where its neighbours stand too close. */
interface Corner extends Point {
  r?: number;
}

/** One lane: its path, and how far along it each stop lies, in percent. */
export interface Lane {
  d: string;
  /** The four steps, the gate, the outcome's label, and 100: the first step again. */
  stops: readonly number[];
}

export interface LoopTrack {
  height: number;
  steps: readonly Point[];
  gate: Point;
  better: Point;
  same: Point;
  /** Heads that show which way the track runs; `angle` in degrees, 0 pointing right. */
  heads: readonly (Point & { angle: number })[];
  lanes: { better: Lane; same: Lane };
}

const length = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);

/** `from` moved towards `to` by `distance`. */
function towards(from: Point, to: Point, distance: number): Point {
  const all = length(from, to);
  const t = all === 0 ? 0 : distance / all;
  return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
}

const at = ({ x, y }: Point) => `${Math.round(x * 100) / 100} ${Math.round(y * 100) / 100}`;

/**
 * The way through right-angled `corners`, and the distance along it at each of `stops`. The stops
 * lie on the straight parts, in the order they are passed; test/loop-track.test.ts holds them there
 * at every width.
 */
function lane(corners: readonly Corner[], stops: readonly Point[]): Lane {
  let d = `M${at(corners[0]!)}`;
  let travelled = 0;
  let next = 0;
  const distances: number[] = [];
  let from: Point = corners[0]!;
  for (let i = 1; i < corners.length; i++) {
    const corner = corners[i]!;
    const after = corners[i + 1];
    const r = after
      ? Math.min(corner.r ?? 0, length(corners[i - 1]!, corner) / 2, length(corner, after) / 2)
      : 0;
    const end = towards(corner, corners[i - 1]!, r);
    // The stops on this straight part: those the way passes before its end.
    while (next < stops.length) {
      const stop = stops[next]!;
      const onIt = Math.abs(length(from, stop) + length(stop, end) - length(from, end)) < 0.5;
      if (!onIt) break;
      distances.push(travelled + length(from, stop));
      next += 1;
    }
    travelled += length(from, end);
    d += `L${at(end)}`;
    from = end;
    if (after && r > 0) {
      const start = towards(corner, after, r);
      // A right-angled corner rounded as a quarter circle, drawn the way the lane turns.
      const turn =
        (corner.x - end.x) * (start.y - corner.y) - (corner.y - end.y) * (start.x - corner.x);
      d += `A${r} ${r} 0 0 ${turn > 0 ? 1 : 0} ${at(start)}`;
      travelled += (Math.PI * r) / 2;
      from = start;
    }
  }
  return { d, stops: [...distances.map((distance) => (distance / travelled) * 100), 100] };
}

/** The steps across the top, the gate on the right, the two lanes back along the bottom. */
export function wideTrack(width: number): LoopTrack {
  const [left, right] = [12, Math.max(width, LEAST.wide) - 34];
  const [top, same, bottom] = [30, 304, 372];
  const R = 60;
  const first = left + R + 28;
  const last = right - R - 34;
  const steps = [0, 1, 2, 3].map((i) => ({ x: first + ((last - first) * i) / 3, y: top }));
  const gate = { x: right, y: 180 };
  const merge = left + (right - left) * 0.36;
  const label = (merge + right) / 2;
  const betterLabel = { x: label, y: bottom };
  const sameLabel = { x: label, y: same };
  const start: Corner[] = [steps[0]!, { x: right, y: top, r: R }];
  const home: Corner[] = [{ x: left, y: bottom, r: R }, { x: left, y: top, r: R }, steps[0]!];
  return {
    height: bottom + 30,
    steps,
    gate,
    better: betterLabel,
    same: sameLabel,
    heads: [
      ...[0, 1, 2].map((i) => ({ x: first + ((last - first) * (i + 0.55)) / 3, y: top, angle: 0 })),
      { x: left + (merge - left) * 0.55, y: bottom, angle: 180 },
      { x: left, y: (top + bottom) / 2, angle: -90 },
    ],
    lanes: {
      better: lane(
        [...start, { x: right, y: bottom, r: R }, ...home],
        [...steps, gate, betterLabel],
      ),
      same: lane(
        [
          ...start,
          { x: right, y: same, r: R },
          { x: merge, y: same, r: 28 },
          { x: merge, y: bottom, r: 28 },
          ...home,
        ],
        [...steps, gate, sameLabel],
      ),
    },
  };
}

/** The steps down the left, the gate under them, the two lanes across to the way back up. */
export function narrowTrack(width: number): LoopTrack {
  const [left, right] = [24, Math.max(width, LEAST.narrow) - 8];
  // The way back comes in over the first step, clear of the step's own words.
  const back = 8;
  const top = 58;
  const row = 92;
  const R = 22;
  const steps = [0, 1, 2, 3].map((i) => ({ x: left, y: top + row * i }));
  const gate = { x: left, y: top + row * 4 };
  const better = gate.y + 64;
  const same = better + 60;
  const betterLabel = { x: (left + right) / 2 + 4, y: better };
  const sameLabel = { x: betterLabel.x, y: same };
  const home: Corner[] = [{ x: right, y: back, r: R }, { x: left, y: back, r: R }, steps[0]!];
  return {
    height: same + 26,
    steps,
    gate,
    better: betterLabel,
    same: sameLabel,
    heads: [
      ...[0, 1, 2, 3].map((i) => ({ x: left, y: top + row * (i + 0.6), angle: 90 })),
      { x: right, y: (back + better) / 2, angle: -90 },
    ],
    lanes: {
      better: lane(
        [steps[0]!, { x: left, y: better, r: R }, { x: right, y: better, r: R }, ...home],
        [...steps, gate, betterLabel],
      ),
      same: lane(
        [steps[0]!, { x: left, y: same, r: R }, { x: right, y: same, r: R }, ...home],
        [...steps, gate, sameLabel],
      ),
    },
  };
}
