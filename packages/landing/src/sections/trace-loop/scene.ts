/**
 * The place the RSI Loop is drawn in, px: a floor at y 0 with five Traces lying on it as tapes,
 * the far end at the back; a long conversation standing behind them; and in front of them the row
 * where what was found becomes a change and the change becomes a version. y grows downwards, z
 * towards the reader. The camera has one pose for every step, and the scroll moves it between two.
 */
import { clamp, mix, smooth } from "../../lib/space";
import type { Camera, Point } from "../../lib/space";

export const LENS = 1500;

/** The steps, in the order the scroll shows them. The first is Exploration Mode's. */
export const STEPS = ["explore", "evaluate", "optimize", "retest", "upgrade"] as const;
export type Step = (typeof STEPS)[number];

/** The tapes: `length` is what lies on the floor of a much longer Trace. */
export const TAPE = { count: 5, width: 254, gap: 16, length: 740, row: 22 } as const;
const SPAN = TAPE.count * TAPE.width + (TAPE.count - 1) * TAPE.gap;
export const tapeX = (i: number) => i * (TAPE.width + TAPE.gap) - SPAN / 2;
export const EDGE = SPAN / 2;

/** Where the Evaluators' lenses stand over the tapes, and the glass the rubric does not pass. */
export const HEAD_Z = -150;
export const GLASS_Z = 46;

/** The row in front, cards that face the reader: centre and width. */
export const CARDS = {
  cause: { x: -424, width: 334 },
  change: { x: 0, width: 438 },
  gate: { x: 424, width: 334 },
} as const;
export const CARD_Z = 222;
export const CARD_HEIGHT = 84;
/** A lens shows so many records, under a line with its name. */
export const LENS_ROWS = 4;
export const LENS_NAME = 24;

/** The conversation behind: one sheet for each Trace file, the oldest furthest back. */
export const SHEET = { width: 392, height: 420 } as const;
export const sheetAt = (i: number): Point => ({
  x: -640 + i * 316,
  y: -(SHEET.height + 60),
  z: -1500 + i * 150,
});
export const NOTES_AT: Point = { x: 470, y: -(SHEET.height + 60), z: -1200 };

interface Pose {
  pivot: Point;
  pitch: number;
  yaw: number;
  scale: number;
}
const BEHIND: Pose = { pivot: { x: 92, y: -262, z: -1240 }, pitch: -5, yaw: 12, scale: 0.86 };
const FLOOR: Pose = { pivot: { x: 0, y: 0, z: -150 }, pitch: -44, yaw: 0, scale: 0.86 };
const POSES: Record<Step, Pose> = {
  explore: BEHIND,
  evaluate: { ...FLOOR, pivot: { x: 0, y: 0, z: -230 }, pitch: -42, scale: 0.9 },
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
  const fit = Math.min(1, width / 1440, height / 600);
  return {
    x: width / 2,
    y: height / 2,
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
