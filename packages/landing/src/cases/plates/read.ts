/**
 * Reads a plate: one network finds its four corners in the small grey picture, a second one looks
 * closer at that place and corrects them, the plate is laid flat, and a third one names each letter.
 */
import { LETTERS } from "./glyphs";
import { Net } from "./net";
import { COUNT, HEIGHT, LETTER_Y, letterX, PLATE_H, WIDTH } from "./picture";
import type { Corners } from "./picture";

/** The small picture the plate is looked for in. */
const SMALL = { w: 80, h: 50, by: 6 };
/** A letter as the second network sees it. */
export const CELL = { w: 16, h: 24 };
/** The closer look: a small square round one corner, as parts of the flat plate. */
const CLOSE = { cells: 16, wide: 0.22, high: 0.42 };
const CELL_W = 0.24;
const CELL_H = 0.56;

export interface Reading {
  corners: Corners;
  text: string;
  /** How sure it is of each letter, 0 to 1. */
  sure: number[];
  /** What it took each letter for otherwise. */
  second: string[];
}

export class Reader {
  /** Ends in four maps, one a corner: the corner is where its map is brightest, on average. */
  readonly finder = new Net(
    [1, SMALL.h, SMALL.w],
    [
      { kind: "conv", out: 8, size: 5, step: 2 },
      { kind: "conv", out: 16, size: 3, step: 2 },
      { kind: "conv", out: 16, size: 5, step: 1 },
      { kind: "conv", out: 16, size: 5, step: 1 },
      { kind: "conv", out: 4, size: 3, step: 1 },
    ],
  );
  /** Says how far one corner is beside its place, in cells of the closer look. */
  readonly closer = new Net(
    [1, CLOSE.cells, CLOSE.cells],
    [
      { kind: "conv", out: 8, size: 5, step: 1 },
      { kind: "conv", out: 12, size: 3, step: 2 },
      { kind: "dense", out: 32 },
      { kind: "dense", out: 2 },
    ],
  );
  readonly namer = new Net(
    [1, CELL.h, CELL.w],
    [
      { kind: "conv", out: 8, size: 3, step: 1 },
      { kind: "pool" },
      { kind: "conv", out: 16, size: 3, step: 1 },
      { kind: "pool" },
      { kind: "dense", out: 48 },
      { kind: "dense", out: LETTERS.length },
    ],
  );

  get nets() {
    return [this.finder, this.closer, this.namer];
  }

  pack(): Uint8Array {
    const parts = this.nets.map((net) => net.pack());
    const all = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
    let at = 0;
    for (const part of parts) {
      all.set(part, at);
      at += part.length;
    }
    return all;
  }

  static from(bytes: Uint8Array): Reader {
    const reader = new Reader();
    let at = 0;
    for (const net of reader.nets) {
      net.unpack(bytes.subarray(at));
      at += net.packed;
    }
    return reader;
  }

  find(small: Float32Array): Corners {
    const maps = this.finder.forward(small);
    const [, h, w] = this.finder.stages.at(-1)!.to;
    return [0, 1, 2, 3].flatMap((c) => {
      const map = maps.subarray(c * h * w, (c + 1) * h * w);
      const share = softmax(map);
      let x = 0;
      let y = 0;
      for (let i = 0; i < share.length; i++) {
        x += share[i]! * (i % w);
        y += share[i]! * ((i / w) | 0);
      }
      return [(x + 0.5) / w, (y + 0.5) / h];
    });
  }

  /** The corners once more, each moved by what the closer look says. */
  correct(grey: Float32Array, corners: Corners): Corners {
    return moved(
      corners,
      [0, 1, 2, 3].flatMap((c) => [...this.closer.forward(closeUp(grey, corners, c))]),
    );
  }

  name(cell: Float32Array): Float32Array {
    return softmax(this.namer.forward(cell));
  }

  read(grey: Float32Array): Reading {
    const corners = this.correct(grey, this.correct(grey, this.find(shrink(grey))));
    const reading: Reading = { corners, text: "", sure: [], second: [] };
    for (const cell of cells(grey, corners)) {
      const share = this.name(cell);
      let best = 0;
      for (let i = 1; i < share.length; i++) if (share[i]! > share[best]!) best = i;
      let second = best ? 0 : 1;
      for (let i = 0; i < share.length; i++)
        if (i !== best && share[i]! > share[second]!) second = i;
      reading.text += LETTERS[best];
      reading.sure.push(share[best]!);
      reading.second.push(LETTERS[second]!);
    }
    return reading;
  }
}

export function softmax(values: Float32Array): Float32Array {
  let most = -Infinity;
  for (const v of values) most = Math.max(most, v);
  const share = values.map((v) => Math.exp(v - most));
  let sum = 0;
  for (const v of share) sum += v;
  return share.map((v) => v / sum);
}

/** Light without colour. */
export function greyOf(rgb: Float32Array): Float32Array {
  const grey = new Float32Array(rgb.length / 3);
  for (let i = 0; i < grey.length; i++)
    grey[i] = 0.3 * rgb[i * 3]! + 0.59 * rgb[i * 3 + 1]! + 0.11 * rgb[i * 3 + 2]!;
  return grey;
}

/** Brought to a common brightness, so that night and day look alike to the network. */
function even(values: Float32Array): Float32Array {
  let mean = 0;
  for (const v of values) mean += v;
  mean /= values.length;
  let spread = 0;
  for (const v of values) spread += (v - mean) ** 2;
  spread = Math.sqrt(spread / values.length) + 0.02;
  for (let i = 0; i < values.length; i++) values[i] = (values[i]! - mean) / spread;
  return values;
}

export function shrink(grey: Float32Array): Float32Array {
  const { w, h, by } = SMALL;
  const small = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let j = 0; j < by; j++)
        for (let i = 0; i < by; i++) sum += grey[(y * by + j) * WIDTH + x * by + i]!;
      small[y * w + x] = sum / (by * by);
    }
  return even(small);
}

/** From the flat plate (each side 0 to 1) to the picture: the one view that fits four corners. */
function flatten(c: Corners): (x: number, y: number) => [number, number] {
  const [x0, y0, x1, y1, x2, y2, x3, y3] = c as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const dx1 = x1 - x2;
  const dx2 = x3 - x2;
  const dy1 = y1 - y2;
  const dy2 = y3 - y2;
  const sx = x0 - x1 + x2 - x3;
  const sy = y0 - y1 + y2 - y3;
  const det = dx1 * dy2 - dx2 * dy1 || 1e-9;
  const g = (sx * dy2 - dx2 * sy) / det;
  const h = (dx1 * sy - sx * dy1) / det;
  return (x, y) => {
    const w = g * x + h * y + 1;
    return [
      ((x1 - x0 + g * x1) * x + (x3 - x0 + h * x3) * y + x0) / w,
      ((y1 - y0 + g * y1) * x + (y3 - y0 + h * y3) * y + y0) / w,
    ];
  };
}

const SQUARE = [0, 0, 1, 0, 1, 1, 0, 1];
/** Which way the plate lies from each corner: mirrored by it, all four look like the top left one. */
const INWARD = SQUARE.map((v) => 1 - 2 * v);

/** The neighbourhood of a corner, laid flat, mirrored and evened. */
export function closeUp(grey: Float32Array, corners: Corners, corner: number): Float32Array {
  const at = flatten(corners);
  const { cells: n, wide, high } = CLOSE;
  const patch = new Float32Array(n * n);
  const c = corner * 2;
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const [u, v] = at(
        SQUARE[c]! + INWARD[c]! * ((x + 0.5) / n - 0.5) * wide,
        SQUARE[c + 1]! + INWARD[c + 1]! * ((y + 0.5) / n - 0.5) * high,
      );
      patch[y * n + x] = sample(grey, u * WIDTH - 0.5, v * HEIGHT - 0.5);
    }
  return even(patch);
}

/** The corners after each has gone this far over the flat plate. */
function moved(corners: Corners, by: ArrayLike<number>): Corners {
  const at = flatten(corners);
  return [0, 2, 4, 6].flatMap((c) =>
    at(
      SQUARE[c]! + (INWARD[c]! * by[c]! * CLOSE.wide) / CLOSE.cells,
      SQUARE[c + 1]! + (INWARD[c + 1]! * by[c + 1]! * CLOSE.high) / CLOSE.cells,
    ),
  );
}

/** How far the true corners are from these, as the closer look should say it. */
export function beside(corners: Corners, truth: Corners): number[] {
  const back = flatten(corners);
  // The way back from the picture to the flat plate, step by step: it is nearly straight here.
  return [0, 2, 4, 6].flatMap((c) => {
    let x = SQUARE[c]!;
    let y = SQUARE[c + 1]!;
    for (let n = 0; n < 6; n++) {
      const [u, v] = back(x, y);
      const [ux, vx] = back(x + 1e-3, y);
      const [uy, vy] = back(x, y + 1e-3);
      const a = (ux - u) * 1e3;
      const b = (uy - u) * 1e3;
      const d = (vx - v) * 1e3;
      const e = (vy - v) * 1e3;
      const du = truth[c]! - u;
      const dv = truth[c + 1]! - v;
      const det = a * e - b * d || 1e-9;
      x += (e * du - b * dv) / det;
      y += (a * dv - d * du) / det;
    }
    return [
      (INWARD[c]! * (x - SQUARE[c]!) * CLOSE.cells) / CLOSE.wide,
      (INWARD[c + 1]! * (y - SQUARE[c + 1]!) * CLOSE.cells) / CLOSE.high,
    ];
  });
}

/** The letters of a plate with these corners, each cut out, laid flat and evened. */
export function cells(grey: Float32Array, corners: Corners): Float32Array[] {
  const at = flatten(corners);
  return Array.from({ length: COUNT }, (_, n) => {
    const left = letterX(n) - CELL_W / 2;
    const cell = new Float32Array(CELL.w * CELL.h);
    for (let y = 0; y < CELL.h; y++)
      for (let x = 0; x < CELL.w; x++) {
        const px = left + ((x + 0.5) / CELL.w) * CELL_W;
        const py = LETTER_Y + ((y + 0.5) / CELL.h - 0.5) * CELL_H;
        const [u, v] = at((px + 1) / 2, (py / PLATE_H + 1) / 2);
        cell[y * CELL.w + x] = sample(grey, u * WIDTH - 0.5, v * HEIGHT - 0.5);
      }
    return even(cell);
  });
}

function sample(grey: Float32Array, u: number, v: number): number {
  const x = Math.max(0, Math.min(WIDTH - 1.001, u));
  const y = Math.max(0, Math.min(HEIGHT - 1.001, v));
  const i = x | 0;
  const j = y | 0;
  const fx = x - i;
  const fy = y - j;
  const at = j * WIDTH + i;
  return (
    (grey[at]! * (1 - fx) + grey[at + 1]! * fx) * (1 - fy) +
    (grey[at + WIDTH]! * (1 - fx) + grey[at + WIDTH + 1]! * fx) * fy
  );
}
