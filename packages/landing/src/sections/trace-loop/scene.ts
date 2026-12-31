/**
 * The place the RSI Loop is drawn in, px: a floor at y 0. On its left lies one long conversation as
 * a tape, on its right the five Traces of an evaluation. In front of both is a row for what was
 * found in them. y grows downwards, z towards the reader. The scroll goes through four beats, and
 * the camera has one pose for each.
 */
import { clamp, mix, project, smooth } from "../../lib/space";
import type { Camera, Point } from "../../lib/space";

export const LENS = 2200;

/** What the visitor reads under the figure. The review has two beats: the reading, and the cause. */
export const STEPS = ["explore", "review", "upgrade"] as const;
export type Step = (typeof STEPS)[number];
export const BEATS = ["explore", "read", "cause", "upgrade"] as const;
export const STEP_OF = [0, 1, 1, 2] as const;

/** The tapes: `length` is what lies on the floor of a much longer Trace. */
export const TAPE = { gap: 14, length: 640, row: 42, font: 17, inset: 14 } as const;
export const EDGE = 714;

/** Tapes side by side, `at` being where their middle is. */
const fieldOf = (count: number, at: number, half: number) => {
  const width = (half * 2 - (count - 1) * TAPE.gap) / count;
  return { count, at, width, left: (i: number) => at - half + i * (width + TAPE.gap) };
};
export type Field = ReturnType<typeof fieldOf>;
export const CASES = fieldOf(5, 0, EDGE);
export const TALK = fieldOf(1, -1500, 330);

/** A lens shows two lines, under the name of who reads. */
export const LENS_ROW = 38;
export const LENS_ROWS = 2;
export const LENS_NAME = 40;
export const LENS_HEIGHT = LENS_NAME + LENS_ROWS * LENS_ROW + 10;
/** Where the lenses stand, over the end of their tapes, and where the lines out of them meet. */
export const HEAD_Z = -10;
export const JOIN_Z = 62;

/** The row in front, cards that face the reader: centre and width. */
export const CARDS = {
  habit: { x: TALK.at, width: 460 },
  cause: { x: 0, width: 640 },
  v1: { x: -470, width: 150 },
  change: { x: 0, width: 560 },
  v2: { x: 470, width: 150 },
} as const;
export const CARD_Z = 176;
export const CARD_HEIGHT = 72;

interface Pose {
  pivot: Point;
  pitch: number;
  scale: number;
}
const POSES: Record<(typeof BEATS)[number], Pose> = {
  explore: { pivot: { x: TALK.at, y: 0, z: -140 }, pitch: -42, scale: 1 },
  read: { pivot: { x: 0, y: 0, z: -226 }, pitch: -42, scale: 0.865 },
  cause: { pivot: { x: 0, y: 0, z: -138 }, pitch: -42, scale: 0.865 },
  upgrade: { pivot: { x: 0, y: 0, z: -128 }, pitch: -46, scale: 0.88 },
};

/** Where on the scroll every beat stands still, to be read; the reading has the longest. */
const REST: readonly (readonly [from: number, to: number])[] = [
  [0, 0.16],
  [0.27, 0.52],
  [0.6, 0.78],
  [0.88, 1],
];

/** Which beat the scroll is in, and how far the camera is on its way to the next. */
export function placeAt(progress: number): { beat: number; way: number } {
  const at = clamp(progress);
  const from = REST.findLastIndex(([start]) => at >= start);
  const next = REST[from + 1];
  if (!next) return { beat: from, way: from };
  const left = REST[from]![1];
  const way = smooth((at - left) / (next[0] - left));
  return { beat: from + (way > 0.5 ? 1 : 0), way: from + way };
}

/** The camera at `way` beats, over a stage of this size. */
export function cameraAt(way: number, width: number, height: number): Camera {
  const from = Math.min(BEATS.length - 1, Math.floor(way));
  const a = POSES[BEATS[from]!];
  const b = POSES[BEATS[Math.min(BEATS.length - 1, from + 1)]!];
  const t = way - from;
  // On a low stage the far ends of the tapes, which fade anyway, give way before the text does.
  const fit = Math.min(1, width / 1440, height / 500);
  return {
    x: width / 2,
    y: Math.min(height / 2, height - 270 * fit),
    z: 0,
    pitch: mix(a.pitch, b.pitch, t),
    yaw: 0,
    scale: mix(a.scale, b.scale, t) * fit,
    pivot: {
      x: mix(a.pivot.x, b.pivot.x, t),
      y: 0,
      z: mix(a.pivot.z, b.pivot.z, t),
    },
  };
}

/** Where a point is seen on a stage of this size, whose eye stands before its middle. */
export const seenFrom = (camera: Camera, width: number, height: number) => (point: Point) =>
  project(camera, { x: width / 2, y: height / 2 }, point, LENS);

/** A point `up` px high on a sheet that stands at `z` and faces the reader. */
export const onUpright = (pitch: number, z: number, up: number) => {
  const lean = (-pitch * Math.PI) / 180;
  return { y: -up * Math.cos(lean), z: z - up * Math.sin(lean) };
};
