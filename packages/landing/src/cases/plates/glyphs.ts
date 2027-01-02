/**
 * The letters of the sample plates, drawn as pen strokes on a grid of 10 by 16: a lettering of its
 * own, so that no font is needed to draw a plate. I and O are left out, as on real plates: they
 * look like 1 and 0.
 */
export const STROKES: Record<string, string> = {
  0: "M0 4Q0 0 5 0Q10 0 10 4L10 12Q10 16 5 16Q0 16 0 12L0 4",
  1: "M2 3L6 0L6 16",
  2: "M0 4Q0 0 5 0Q10 0 10 4Q10 7 7 9L0 16L10 16",
  3: "M0 3Q1 0 5 0Q10 0 10 4Q10 7.5 5 7.5Q10 7.5 10 12Q10 16 5 16Q1 16 0 13",
  4: "M7 16L7 0L0 11L10 11",
  5: "M9 0L1 0L0.5 7Q2 6 5 6Q10 6 10 11Q10 16 5 16Q1 16 0 13",
  6: "M9 1.5Q8 0 5 0Q0 0 0 6L0 11Q0 16 5 16Q10 16 10 11Q10 6.5 5 6.5Q1 6.5 0 10",
  7: "M0 0L10 0L4 16",
  8: "M5 7.5Q0.7 7.5 0.7 3.7Q0.7 0 5 0Q9.3 0 9.3 3.7Q9.3 7.5 5 7.5Q0 7.5 0 11.8Q0 16 5 16Q10 16 10 11.8Q10 7.5 5 7.5",
  9: "M1 14.5Q2 16 5 16Q10 16 10 10L10 5Q10 0 5 0Q0 0 0 5Q0 9.5 5 9.5Q9 9.5 10 6",
  A: "M0 16L5 0L10 16M2 11L8 11",
  B: "M0 0L0 16L5.5 16Q10 16 10 11.8Q10 7.5 5.5 7.5L0 7.5M0 0L5 0Q9.3 0 9.3 3.7Q9.3 7.5 5 7.5",
  C: "M10 4Q9.5 0 5 0Q0 0 0 5L0 11Q0 16 5 16Q9.5 16 10 12",
  D: "M0 0L0 16L4 16Q10 16 10 10L10 6Q10 0 4 0L0 0",
  E: "M10 0L0 0L0 16L10 16M0 7.5L8 7.5",
  F: "M10 0L0 0L0 16M0 7.5L8 7.5",
  G: "M10 4Q9.5 0 5 0Q0 0 0 5L0 11Q0 16 5 16Q10 16 10 11L10 8.5L5.5 8.5",
  H: "M0 0L0 16M10 0L10 16M0 7.5L10 7.5",
  J: "M9 0L9 11Q9 16 4.5 16Q0.5 16 0 12",
  K: "M0 0L0 16M10 0L0 9.5M3.5 6.5L10 16",
  L: "M0 0L0 16L10 16",
  M: "M0 16L0 0L5 9L10 0L10 16",
  N: "M0 16L0 0L10 16L10 0",
  P: "M0 16L0 0L5.5 0Q10 0 10 4.5Q10 9 5.5 9L0 9",
  Q: "M0 4Q0 0 5 0Q10 0 10 4L10 12Q10 16 5 16Q0 16 0 12L0 4M6 11.5L10 16.5",
  R: "M0 16L0 0L5.5 0Q10 0 10 4.5Q10 9 5.5 9L0 9M5 9L10 16",
  S: "M9.7 3.5Q9 0 5 0Q0.3 0 0.3 4Q0.3 7 5 7.8Q10 8.7 10 12Q10 16 5 16Q0.6 16 0 12.5",
  T: "M0 0L10 0M5 0L5 16",
  U: "M0 0L0 11Q0 16 5 16Q10 16 10 11L10 0",
  V: "M0 0L5 16L10 0",
  W: "M0 0L2.5 16L5 5L7.5 16L10 0",
  X: "M0 0L10 16M10 0L0 16",
  Y: "M0 0L5 8L10 0M5 8L5 16",
  Z: "M0 0L10 0L0 16L10 16",
};

/** Every letter a plate can carry, in the order of the model's answers. */
export const LETTERS = Object.keys(STROKES);

/** Only in the words along a plate's edge, which nobody has to read. */
const WORDS: Record<string, string> = { ...STROKES, I: "M5 0L5 16", O: STROKES["0"]!, " ": "" };

/** Distance to the nearest stroke, as a picture: 1 grid unit is `FINE` cells, `EDGE` units round it. */
const FINE = 3;
const EDGE = 3;
const WIDE = (10 + 2 * EDGE) * FINE + 1;
const HIGH = (16 + 2 * EDGE) * FINE + 1;
const fields = new Map<string, Float32Array>();

function lines(path: string): number[][] {
  const found: number[][] = [];
  let x = 0;
  let y = 0;
  for (const [, kind, rest] of path.matchAll(/([MLQ])([^MLQ]*)/g)) {
    const n = rest!.trim().split(/\s+/).map(Number);
    if (kind === "L") found.push([x, y, n[0]!, n[1]!]);
    if (kind === "Q") {
      let [px, py] = [x, y];
      for (let i = 1; i <= 6; i++) {
        const t = i / 6;
        const a = (1 - t) * (1 - t);
        const b = 2 * t * (1 - t);
        const qx = a * x + b * n[0]! + t * t * n[2]!;
        const qy = a * y + b * n[1]! + t * t * n[3]!;
        found.push([px, py, qx, qy]);
        [px, py] = [qx, qy];
      }
    }
    [x, y] = n.slice(-2) as [number, number];
  }
  return found;
}

function field(letter: string): Float32Array {
  const ready = fields.get(letter);
  if (ready) return ready;
  const made = new Float32Array(WIDE * HIGH);
  const strokes = lines(WORDS[letter]!);
  for (let j = 0; j < HIGH; j++)
    for (let i = 0; i < WIDE; i++) {
      const px = i / FINE - EDGE;
      const py = j / FINE - EDGE;
      let near = 99;
      for (const [ax, ay, bx, by] of strokes as [number, number, number, number][]) {
        const dx = bx - ax;
        const dy = by - ay;
        const t = Math.max(
          0,
          Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)),
        );
        near = Math.min(near, Math.hypot(px - ax - t * dx, py - ay - t * dy));
      }
      made[j * WIDE + i] = near;
    }
  fields.set(letter, made);
  return made;
}

/** How far a point of the grid is from the letter's strokes, in grid units. */
export function distance(letter: string, x: number, y: number): number {
  const u = (x + EDGE) * FINE;
  const v = (y + EDGE) * FINE;
  if (u < 0 || v < 0 || u >= WIDE - 1 || v >= HIGH - 1) return 9;
  const from = field(letter);
  const i = u | 0;
  const j = v | 0;
  const at = j * WIDE + i;
  const fu = u - i;
  const fv = v - j;
  return (
    (from[at]! * (1 - fu) + from[at + 1]! * fu) * (1 - fv) +
    (from[at + WIDE]! * (1 - fu) + from[at + WIDE + 1]! * fu) * fv
  );
}
