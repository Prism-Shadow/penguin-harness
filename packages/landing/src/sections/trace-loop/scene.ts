/**
 * The picture of the RSI Loop, px. A ring lies on a floor, and the Agent stands on it, at the
 * front: what it does begins with it, goes round and comes back to it. Inside the ring lie tapes:
 * what the Agent digs in, and then the Traces of its evaluation. The ring is drawn by the stage's
 * arithmetic (stage/pose.ts), the tapes by a camera over the same floor.
 */
import { clamp, project, smooth } from "../../lib/space";
import type { Camera, Point } from "../../lib/space";
import { onRing, poseOf } from "../stage/pose";
import type { Stance } from "../stage/pose";

export const LENS = 2200;

/** What the visitor reads. The review has two beats, the reading and the cause. */
export const STEPS = ["dig", "review", "evolve"] as const;
export type Step = (typeof STEPS)[number];
/** The last beat is the first one again, for the same Agent in its next version. */
export const BEATS = ["dig", "read", "cause", "evolve", "again"] as const;
export const STEP_OF = [0, 1, 1, 2, 0] as const;
/** How far round the ring the Agent's work has come in each beat, in rounds. */
export const ROUND = [0.33, 0.5, 0.56, 1, 1.33] as const;
/** Where on it each step is done. */
export const DONE_AT = [0.33, 0.5, 0.67] as const;

export const TAPE = { gap: 14, row: 44, font: 20, inset: 16 } as const;
export const EDGE = 714;

/** Tapes side by side, `at` being where their middle is. */
const fieldOf = (count: number, at: number, half: number) => {
  const width = (half * 2 - (count - 1) * TAPE.gap) / count;
  return { count, at, width, left: (i: number) => at - half + i * (width + TAPE.gap) };
};
export type Field = ReturnType<typeof fieldOf>;
export const CASES = fieldOf(5, 0, EDGE);
export const sourcesOf = (count: number) => fieldOf(count, 0, [0, 250, 480, 620, EDGE][count]!);

/** A lens shows two lines, under the name of who reads. */
export const LENS_ROW = 38;
export const LENS_ROWS = 2;
export const LENS_NAME = 40;
export const LENS_HEIGHT = LENS_NAME + LENS_ROWS * LENS_ROW + 10;
/** Where the lenses stand, over the end of their tapes. */
export const HEAD_Z = -2;

/** The Agent's card, which has the ring's front behind its middle. */
export const AGENT = { width: 500, height: 92 } as const;

/** Where on the scroll every beat stands still, to be read; the reading has the longest. */
const REST: readonly (readonly [from: number, to: number])[] = [
  [0, 0.14],
  [0.22, 0.42],
  [0.49, 0.63],
  [0.7, 0.86],
  [0.93, 1],
];

/** Which beat the scroll is in, and how far it is on its way to the next. */
export function placeAt(progress: number): { beat: number; way: number } {
  const at = clamp(progress);
  const from = REST.findLastIndex(([start]) => at >= start);
  const next = REST[from + 1];
  if (!next) return { beat: from, way: from };
  const left = REST[from]![1];
  const way = smooth((at - left) / (next[0] - left));
  return { beat: from + (way > 0.5 ? 1 : 0), way: from + way };
}

/** How far below its middle a ring of radius 1 comes at the front, and above it at the back. */
function reachOf(lean: number) {
  const unit = poseOf({ x: 0, y: 0, radius: 1, spread: 0, open: 1, turn: 0, lean, roll: 0 });
  return { front: onRing(unit, Math.PI / 2).y, back: -onRing(unit, -Math.PI / 2).y };
}
/** Left free for the line under the Agent, and for the name over the back of the ring. */
const BELOW = 64;
const ABOVE = 64;
const RADIUS = 630;

/** The ring on a stage of this size: a low stage sees it flatter, and only then smaller. */
function layoutOf(width: number, height: number) {
  const wide = Math.min(1, width / 1440);
  const free = height - ABOVE - BELOW;
  const tall = (lean: number, fit: number) => {
    const { front, back } = reachOf(lean);
    return (RADIUS * (front + back) + AGENT.height / 2) * fit;
  };
  let lean = 1.15;
  while (lean < 1.4 && tall(lean, wide) > free) lean += 0.01;
  const fit = wide * Math.min(1, free / tall(lean, wide));
  return { lean, fit, spare: free - tall(lean, fit) };
}

export function ringOn(width: number, height: number): Stance {
  const { lean, fit, spare } = layoutOf(width, height);
  const radius = RADIUS * fit;
  return {
    x: width / 2,
    y: ABOVE + spare * 0.4 + radius * reachOf(lean).back,
    radius,
    spread: 0.3,
    open: 1,
    turn: 0,
    lean,
    roll: 0,
  };
}

/** The place on the ring `round` rounds after the Agent's. */
export const ringAngle = (round: number) => Math.PI / 2 + round * Math.PI * 2;
/** Where the front half of the ring is first seen at `x`, or else below `y`, from the outside. */
export function frontAt(stance: Stance, x: number, y = -Infinity): number {
  const pose = poseOf(stance);
  const right = x > stance.x;
  // From the side to the front, x and y only go one way.
  let [outer, inner] = [right ? 0 : Math.PI, Math.PI / 2];
  for (let i = 0; i < 24; i++) {
    const middle = (outer + inner) / 2;
    const at = onRing(pose, middle);
    const reached = (right ? at.x <= x : at.x >= x) && at.y >= y;
    if (reached) inner = middle;
    else outer = middle;
  }
  return inner;
}
export const onStage = (stance: Stance) => {
  const pose = poseOf(stance);
  return (angle: number) => onRing(pose, angle);
};

/** The camera over the tapes: their near end lies a little before the Agent's card. */
export function cameraOn(width: number, height: number): Camera & { fit: number } {
  const { fit } = layoutOf(width, height);
  const front = onStage(ringOn(width, height))(Math.PI / 2).y;
  return {
    fit,
    x: width / 2,
    y: front - (AGENT.height / 2 + 30) * fit,
    z: 0,
    pitch: -52,
    yaw: 0,
    scale: 0.88 * fit,
    pivot: { x: 0, y: 0, z: HEAD_Z },
  };
}

/** How far back the tapes are seen: inside the ring, and not up to its back. */
export function lengthOn(view: Camera, width: number, height: number): number {
  const ring = onStage(ringOn(width, height));
  const [front, back] = [ring(ringAngle(0)).y, ring(ringAngle(0.5)).y];
  const see = seenFrom(view, width, height);
  let length = 200;
  while (length < 760 && see({ x: 0, y: 0, z: -length }).y > back + (front - back) * 0.22)
    length += 10;
  return length;
}

/** Where a point is seen on a stage of this size, whose eye stands before its middle. */
export const seenFrom = (camera: Camera, width: number, height: number) => (point: Point) =>
  project(camera, { x: width / 2, y: height / 2 }, point, LENS);
