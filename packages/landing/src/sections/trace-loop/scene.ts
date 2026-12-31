/**
 * The place the RSI Loop is drawn in, px: a floor at y 0. On its left a long conversation lies as
 * three tapes, one for each Trace file; on its right lie the five Traces of an evaluation. In front
 * of both is a row of cards, for what was found in them. y grows downwards, z towards the reader.
 * The camera has one pose for every step, and the scroll moves it between two.
 */
import { clamp, mix, smooth } from "../../lib/space";
import type { Camera, Point } from "../../lib/space";

export const LENS = 2200;

/** The steps, in the order the scroll shows them. The first is Exploration Mode's. */
export const STEPS = ["explore", "evaluate", "optimize", "retest", "upgrade"] as const;
export type Step = (typeof STEPS)[number];

/** The tapes: `length` is what lies on the floor of a much longer Trace. */
export const TAPE = { gap: 12, length: 760, row: 24 } as const;
export const EDGE = 714;

/** A field of tapes side by side, `at` being where its middle is. */
const fieldOf = (count: number, at: number) => {
  const width = (EDGE * 2 - (count - 1) * TAPE.gap) / count;
  return { count, at, width, left: (i: number) => at - EDGE + i * (width + TAPE.gap) };
};
export const CASES = fieldOf(5, 0);
export const FILES = fieldOf(3, -1760);

/** A lens shows so many records, under a line with the name of who reads. */
export const LENS_ROW = 28;
export const LENS_ROWS = 3;
export const LENS_NAME = 30;
export const LENS_HEIGHT = LENS_NAME + LENS_ROWS * LENS_ROW + 6;
/** Where the lenses stand: over the cases, and over the end of the files. */
export const HEAD_Z = -146;
export const FILE_HEAD_Z = -54;
/** The glass the rubric does not pass. */
export const GLASS_Z = 46;

/** The row in front, cards that face the reader: centre and width. */
export const CARDS = {
  habit: { x: FILES.at - 366, width: 520 },
  note: { x: FILES.at + 366, width: 520 },
  cause: { x: -458, width: 368 },
  change: { x: 0, width: 452 },
  gate: { x: 458, width: 368 },
} as const;
export const CARD_Z = 222;
export const CARD_HEIGHT = 88;

interface Pose {
  pivot: Point;
  pitch: number;
  yaw: number;
  scale: number;
}
const FLOOR: Pose = { pivot: { x: 0, y: 0, z: -166 }, pitch: -44, yaw: 0, scale: 0.84 };
const POSES: Record<Step, Pose> = {
  explore: { ...FLOOR, pivot: { x: FILES.at, y: 0, z: -166 } },
  evaluate: { ...FLOOR, pivot: { x: 0, y: 0, z: -236 }, pitch: -46, scale: 0.87 },
  optimize: FLOOR,
  retest: FLOOR,
  upgrade: FLOOR,
};

/** The share of a step's stretch in which the picture stands still, to be read. */
const REST = 0.68;

/** Which step the scroll is in, and how far the camera is on its way to the next. */
export function placeAt(progress: number): { step: number; way: number } {
  const last = STEPS.length - 1;
  const at = clamp(progress) * (last + REST);
  const from = Math.min(last, Math.floor(at));
  const way = from === last ? 0 : smooth((at - from - REST) / (1 - REST));
  return { step: from + (way > 0.5 ? 1 : 0), way: from + way };
}

/** The camera at `way` steps, over a stage of this size. */
export function cameraAt(way: number, width: number, height: number): Camera {
  const from = Math.min(STEPS.length - 1, Math.floor(way));
  const a = POSES[STEPS[from]!];
  const b = POSES[STEPS[Math.min(STEPS.length - 1, from + 1)]!];
  const t = way - from;
  // On a low stage the far ends of the tapes, which fade anyway, give way before the text does.
  const fit = Math.min(1, width / 1440, height / 530);
  return {
    x: width / 2,
    y: Math.min(height / 2, height - 295 * fit),
    z: 0,
    pitch: mix(a.pitch, b.pitch, t),
    yaw: mix(a.yaw, b.yaw, t),
    scale: mix(a.scale, b.scale, t) * fit,
    pivot: {
      x: mix(a.pivot.x, b.pivot.x, t),
      y: mix(a.pivot.y, b.pivot.y, t),
      z: mix(a.pivot.z, b.pivot.z, t),
    },
  };
}

/** A point `up` px high on a sheet that stands at `z` and faces the reader. */
export const onUpright = (pitch: number, z: number, up: number) => {
  const lean = (-pitch * Math.PI) / 180;
  return { y: -up * Math.cos(lean), z: z - up * Math.sin(lean) };
};
