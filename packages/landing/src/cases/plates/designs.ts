/**
 * What a state would print on its plates, without the number: the ground with a little scenery, the
 * state's name, a motto and the two stickers. The states are invented.
 */
import { distance } from "./glyphs";

type Colour = readonly [number, number, number];
interface Design {
  state: string;
  motto: string;
  /** The colour of the number. */
  ink: Colour;
  words: Colour;
  top: Colour;
  bottom: Colour;
  /** Hills along the lower edge, or none. */
  hills?: Colour;
  sun?: Colour;
}

const DESIGNS: readonly Design[] = [
  {
    state: "NORTH CASCADE",
    motto: "EVERGREEN COAST",
    ink: [0.05, 0.1, 0.3],
    words: [0.62, 0.1, 0.13],
    top: [0.95, 0.97, 0.99],
    bottom: [0.7, 0.84, 0.94],
    hills: [0.6, 0.75, 0.86],
  },
  {
    state: "RED MESA",
    motto: "LAND OF LONG LIGHT",
    ink: [0.38, 0.05, 0.05],
    words: [0.45, 0.07, 0.06],
    top: [0.98, 0.83, 0.36],
    bottom: [0.96, 0.66, 0.22],
    hills: [0.89, 0.54, 0.2],
  },
  {
    state: "GRAND LAKES",
    motto: "WATER WONDERS",
    ink: [0.95, 0.97, 1],
    words: [0.95, 0.97, 1],
    top: [0.06, 0.17, 0.42],
    bottom: [0.08, 0.3, 0.55],
  },
  {
    state: "PRAIRIE",
    motto: "WIDE OPEN SKIES",
    ink: [0.06, 0.25, 0.16],
    words: [0.06, 0.25, 0.16],
    top: [0.97, 0.95, 0.88],
    bottom: [0.93, 0.9, 0.74],
    hills: [0.79, 0.84, 0.6],
    sun: [0.97, 0.8, 0.45],
  },
];
export const DESIGN_COUNT = DESIGNS.length;

const WIDE = 320;
const HIGH = 160;
const made = new Map<number, Float32Array>();

const soft = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** How much of a word covers a point; the word stands in the middle of `y`. */
function covers(word: string, x: number, y: number, at: number, high: number): number {
  const wide = high * 0.56;
  const step = wide * 1.5;
  const i = Math.floor((x + (word.length * step) / 2) / step);
  const letter = word[i];
  if (!letter || letter === " ") return 0;
  const middle = (i + 0.5) * step - (word.length * step) / 2;
  const gx = ((x - middle) / wide + 0.5) * 10;
  const gy = ((y - at) / high + 0.5) * 16;
  return soft(2.3, 0.9, distance(letter, gx, gy));
}

function paint(n: number): Float32Array {
  const design = DESIGNS[n]!;
  const map = new Float32Array(WIDE * HIGH * 3);
  for (let j = 0; j < HIGH; j++)
    for (let i = 0; i < WIDE; i++) {
      const x = ((i + 0.5) / WIDE) * 2 - 1;
      const y = (j + 0.5) / HIGH - 0.5;
      const colour = [0, 1, 2].map(
        (c) => design.top[c]! + (design.bottom[c]! - design.top[c]!) * (y + 0.5),
      );
      const over = (share: number, by: Colour) => {
        for (let c = 0; c < 3; c++) colour[c] = colour[c]! * (1 - share) + by[c]! * share;
      };
      if (design.sun) over(0.8 * soft(0.3, 0.28, Math.hypot(x - 0.1, y - 0.24)), design.sun);
      if (design.hills) {
        const ridge =
          0.24 -
          0.13 * Math.abs(Math.sin(x * 3.1 + n)) -
          0.06 * Math.abs(Math.sin(x * 8.3 + n * 2));
        over(soft(ridge - 0.01, ridge + 0.01, y), design.hills);
      }
      over(covers(design.state, x, y, -0.365, 0.13), design.words);
      over(covers(design.motto, x, y, 0.4, 0.07), design.words);
      // The stickers for the month and the year.
      for (const [side, tint] of [
        [-1, [0.9, 0.9, 0.88]],
        [1, [0.85, 0.3, 0.16]],
      ] as const) {
        const d = Math.max(Math.abs(x - side * 0.86) - 0.075, Math.abs(y + 0.36) - 0.065);
        over(soft(0.006, -0.006, d), tint);
      }
      for (let c = 0; c < 3; c++) map[(j * WIDE + i) * 3 + c] = colour[c]!;
    }
  return map;
}

/** Writes the ground's colour at a point of the plate into `out`; gives the number's colour. */
export function groundAt(n: number, x: number, y: number, out: number[]): Colour {
  let map = made.get(n);
  if (!map) made.set(n, (map = paint(n)));
  const u = Math.max(0, Math.min(WIDE - 1.001, ((x + 1) / 2) * WIDE - 0.5));
  const v = Math.max(0, Math.min(HIGH - 1.001, (y + 0.5) * HIGH - 0.5));
  const i = u | 0;
  const j = v | 0;
  const fu = u - i;
  const fv = v - j;
  const at = (j * WIDE + i) * 3;
  for (let c = 0; c < 3; c++)
    out[c] =
      (map[at + c]! * (1 - fu) + map[at + 3 + c]! * fu) * (1 - fv) +
      (map[at + WIDE * 3 + c]! * (1 - fu) + map[at + WIDE * 3 + 3 + c]! * fu) * fv;
  return DESIGNS[n]!.ink;
}
