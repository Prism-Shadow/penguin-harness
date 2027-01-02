/**
 * A camera at the gate of a parking lot, drawn by arithmetic: the back of a car with a sample
 * plate, by day or by night, in rain, dirty, from the side, moving. The same seed gives the same picture,
 * in Node and in a browser. The model learns from these pictures and is tested on others of them.
 */
import { DESIGN_COUNT, groundAt } from "./designs";
import { distance, LETTERS } from "./glyphs";

export const WIDTH = 480;
export const HEIGHT = 300;
/** Letters on a plate. */
export const COUNT = 7;
/** The plate in its own units, 12 by 6 inches: half as wide as 1. */
export const PLATE_H = 0.5;

export interface Scene {
  text: string;
  seed: number;
  /** All from 0 to 1. */
  night: number;
  rain: number;
  dirt: number;
  /** Seen from the side: -1 to 1. */
  turn: number;
  blur: number;
}

/** x and y of a corner, as parts of the picture's width and height; clockwise from top left. */
export type Corners = number[];

/** A small generator of numbers from 0 to 1 that always gives the same row for a seed. */
export function numbers(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type Kind = "day" | "night" | "rain" | "dirt";
export const KINDS: Kind[] = ["day", "night", "rain", "dirt"];

/** A random scene of one kind. */
export function sceneOf(kind: Kind, seed: number): Scene {
  const r = numbers(seed ^ 0x5bd1e995);
  const text = Array.from({ length: COUNT }, () => LETTERS[(r() * LETTERS.length) | 0]).join("");
  const hard = kind !== "day";
  return {
    text,
    seed,
    night: kind === "night" ? 0.6 + 0.4 * r() : kind === "day" ? 0.15 * r() : 0.7 * r() * r(),
    rain: kind === "rain" ? 0.5 + 0.5 * r() : 0,
    dirt: kind === "dirt" ? 0.45 + 0.55 * r() : 0.1 * r(),
    turn: (r() * 2 - 1) * (hard ? 0.9 : 0.45),
    blur: hard ? 0.7 * r() * r() : 0.15 * r(),
  };
}

const PAINTS = [
  [0.72, 0.74, 0.77],
  [0.13, 0.15, 0.18],
  [0.5, 0.09, 0.1],
  [0.12, 0.2, 0.38],
  [0.85, 0.85, 0.83],
  [0.25, 0.31, 0.29],
];
/** Size of a letter between the middles of its strokes, in plate units. */
const LETTER_W = 0.155;
const LETTER_H = 0.42;
/** The middle of a letter: three, a gap, and four. */
export const letterX = (i: number) => -0.76 + i * 0.24 + (i > 2 ? 0.08 : 0);
export const LETTER_Y = 0.035;

const clamp = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const soft = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Distance to a box with round corners. */
const box = (x: number, y: number, w: number, h: number, r: number) => {
  const dx = Math.abs(x) - w + r;
  const dy = Math.abs(y) - h + r;
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r;
};

/** Slow waves of light and dark, for dirt and walls. */
function cloud(x: number, y: number, seed: number): number {
  let sum = 0;
  let size = 0.5;
  for (let n = 0; n < 3; n++) {
    const i = Math.floor(x);
    const j = Math.floor(y);
    const fx = soft(0, 1, x - i);
    const fy = soft(0, 1, y - j);
    const at = (p: number, q: number) => {
      let h = Math.imul(p, 374761393) ^ Math.imul(q, 668265263) ^ seed;
      h = Math.imul(h ^ (h >>> 13), 1274126177);
      return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    };
    sum +=
      size *
      ((at(i, j) * (1 - fx) + at(i + 1, j) * fx) * (1 - fy) +
        (at(i, j + 1) * (1 - fx) + at(i + 1, j + 1) * fx) * fy);
    x *= 2.1;
    y *= 2.1;
    size /= 2;
  }
  return sum;
}

/** A picture under way: `draw` does a few rows, so that a page never stops for a whole one. */
export interface Shot {
  scene: Scene;
  rgb: Float32Array;
  corners: Corners;
  /** Draws the rows from the last one on; true once all is done. */
  draw(rows: number): boolean;
}

export function shoot(scene: Scene): Shot {
  const { text, seed, night, rain, dirt, turn, blur } = scene;
  const r = numbers(seed);
  const paint = PAINTS[(r() * PAINTS.length) | 0]!;
  const design = (r() * DESIGN_COUNT) | 0;

  // The plate's plane in front of the camera.
  const yaw = turn * 0.75;
  const pitch = -0.1 - 0.22 * r();
  const roll = (r() - 0.5) * 0.12;
  const far = 4.2 + 2.5 * r();
  const [cy, sy, cp, sp, cr, sr] = [yaw, pitch, roll].flatMap((a) => [
    Math.cos(a),
    Math.sin(a),
  ]) as [number, number, number, number, number, number];
  const ax = [cy * cr, sp * sy * cr + cp * sr, -cp * sy * cr + sp * sr];
  const ay = [-cy * sr, -sp * sy * sr + cp * cr, cp * sy * sr + sp * cr];
  const offX = (r() - 0.5) * 1.5;
  const offY = 0.35 + (r() - 0.5) * 0.9;
  const focal = 1.55 * (WIDTH / 2);
  const project = (x: number, y: number) => {
    const z = ax[2]! * x + ay[2]! * y + far;
    return [
      WIDTH / 2 + (focal * (ax[0]! * x + ay[0]! * y + offX)) / z,
      HEIGHT / 2 + (focal * (ax[1]! * x + ay[1]! * y + offY)) / z,
    ] as const;
  };
  const corners = (
    [
      [-1, -PLATE_H],
      [1, -PLATE_H],
      [1, PLATE_H],
      [-1, PLATE_H],
    ] as const
  ).flatMap(([x, y]) => {
    const [u, v] = project(x, y);
    return [u / WIDTH, v / HEIGHT];
  });
  // The way back, from the picture to the plane: the inverse of [ax ay t].
  const t = [offX, offY, far];
  const m = [
    ay[1]! * t[2]! - t[1]! * ay[2]!,
    t[0]! * ay[2]! - ay[0]! * t[2]!,
    ay[0]! * t[1]! - t[0]! * ay[1]!,
    t[1]! * ax[2]! - ax[1]! * t[2]!,
    ax[0]! * t[2]! - t[0]! * ax[2]!,
    t[0]! * ax[1]! - ax[0]! * t[1]!,
    ax[1]! * ay[2]! - ay[1]! * ax[2]!,
    ay[0]! * ax[2]! - ax[0]! * ay[2]!,
    ax[0]! * ay[1]! - ay[0]! * ax[1]!,
  ];

  const ambient = 1 - 0.9 * night;
  const warm = r() * 0.12;
  const glare = {
    x: (r() - 0.5) * 1.8,
    y: (r() - 0.5) * 0.5,
    power: night * (0.2 + 2.2 * r() * r()),
  };
  const noise = 0.012 + 0.11 * night + 0.05 * rain;
  const wallSeed = (r() * 1e9) | 0;
  const dirtSeed = (r() * 1e9) | 0;
  const lamps = Array.from({ length: 9 }, () => ({
    x: r() * WIDTH,
    y: r() * HEIGHT * 0.34,
    size: 5 + 16 * r(),
    hue: r(),
  }));
  const pixel = far / focal;
  const stroke = 1.25 + 0.3 * r();

  const rgb = new Float32Array(WIDTH * HEIGHT * 3);
  const out = [0, 0, 0];
  const ground = [0, 0, 0];
  const shade = (u: number, v: number) => {
    const cx = (u - WIDTH / 2) / focal;
    const cv = (v - HEIGHT / 2) / focal;
    const w = m[6]! * cx + m[7]! * cv + m[8]!;
    const x = (m[0]! * cx + m[1]! * cv + m[2]!) / w;
    const y = (m[3]! * cx + m[4]! * cv + m[5]!) / w;

    const body = Math.min(box(x, y + 0.45, 3.9, 2.35, 0.55), box(x, y + 3.5, 3.1, 1.5, 0.9));
    let R = 0;
    let G = 0;
    let B = 0;
    // Behind the car: a wall with lamps, and the ground.
    if (body > -0.06) {
      const level = soft(-2.6, 2.6, y);
      const wall = 0.34 + 0.16 * cloud(u / 60, v / 44, wallSeed) - 0.12 * level;
      R = wall * ambient;
      G = wall * 1.02 * ambient;
      B = wall * 1.07 * ambient;
      if (night > 0.3)
        for (const lamp of lamps) {
          const d = Math.hypot(u - lamp.x, v - lamp.y);
          if (d > lamp.size + 2) continue;
          const light = soft(lamp.size + 1, lamp.size - 2, d) * 0.34 * night;
          R += light * (0.7 + 0.5 * lamp.hue);
          G += light * 0.75;
          B += light * (1.2 - 0.7 * lamp.hue);
        }
      if (y > 2.05) {
        const road = (0.2 + 0.1 * cloud(x * 2, y * 7, wallSeed)) * ambient;
        const wet = rain * 0.25 * Math.max(0, 1 - Math.abs(Math.abs(x) - 2.9) * 1.4);
        const shadow = soft(1.9, 3.2, y);
        R = road * shadow + wet * 0.8;
        G = road * shadow;
        B = road * 1.06 * shadow;
      }
    }

    if (body < 0.04) {
      // Painted metal: lighter where it faces the sky, a seam and the bumper below.
      const round = 0.62 + 0.38 * soft(2, -2.6, y) + 0.16 * Math.exp(-((y + 2) * (y + 2)) * 5);
      const shine = 0.1 * soft(0.6, 0, Math.abs(y + 1.9 + x * 0.05));
      let light = round * ambient * (1 - 0.25 * soft(2.9, 3.9, Math.abs(x)));
      light *= 1 - 0.6 * soft(0.05, 0.012, Math.abs(y - 0.82));
      light *= 1 - 0.5 * soft(0.05, 0.012, Math.abs(Math.abs(x) - 2.25) + (y > 0.8 ? 1 : 0));
      if (y > 1.25) light *= 0.35;
      R = paint[0]! * light + shine * ambient;
      G = paint[1]! * light + shine * ambient;
      B = paint[2]! * light + shine * ambient * 1.1;
      const glass = box(x, y + 3.65, 2.75, 1.0, 0.6);
      if (glass < 0) {
        const sky = (0.1 + 0.22 * soft(-2.6, -4.8, y + x * 0.12)) * (0.25 + 0.75 * ambient);
        R = sky * 0.85;
        G = sky;
        B = sky * 1.12;
      }
      const lamp = box(Math.abs(x) - 3.1, y + 1.15, 0.72, 0.34, 0.16);
      if (lamp < 0) {
        const rim = soft(-0.02, -0.1, lamp);
        const on = 0.35 + 0.95 * night;
        R = (0.35 + 0.65 * rim) * (0.55 * ambient + on);
        G = 0.05 * ambient + 0.24 * night * rim * soft(-0.1, -0.3, lamp);
        B = 0.06 * ambient + 0.16 * night * rim * soft(-0.1, -0.3, lamp);
      }
      const nook = box(x, y - 0.02, 1.34, 0.68, 0.12);
      if (nook < 0) {
        const deep = 0.42 + 0.3 * soft(-0.66, 0.66, y);
        R *= deep;
        G *= deep;
        B *= deep;
      }
      const edge = soft(0.04, -0.02, body);
      R *= edge;
      G *= edge;
      B *= edge;
    }
    if (night > 0.05) {
      const bloom =
        (0.34 * night) / (1 + 3.2 * Math.hypot(Math.abs(x) - 3.1, (y + 1.15) * 1.3) ** 2);
      R += bloom;
      G += bloom * 0.14;
      B += bloom * 0.1;
    }

    const plate = box(x, y, 1, PLATE_H, 0.05);
    if (plate < pixel * w) {
      const number = groundAt(design, x, y, ground);
      // 0 on the plate, 1 on a letter.
      let ink = 0;
      for (let i = 0; i < COUNT; i++) {
        const gx = ((x - letterX(i)) / LETTER_W + 0.5) * 10;
        if (gx < -2.5 || gx > 12.5) continue;
        const gy = ((y - LETTER_Y + LETTER_H / 2) / LETTER_H) * 16;
        const wide = (pixel / LETTER_W) * 10 * 0.8;
        ink = Math.max(ink, soft(stroke + wide, stroke - wide, distance(text[i]!, gx, gy)));
      }
      // Four bolts, and the rim of the pressed metal.
      const bolt = Math.hypot(Math.abs(x) - 0.58, Math.abs(y) - 0.43);
      const metal = 0.5 * soft(0.03 + pixel, 0.03 - pixel, bolt) + 0.22 * soft(-0.05, -0.02, plate);
      const mud =
        dirt *
        soft(0.66 - 0.3 * dirt, 0.72, cloud(x * 3.1 + 40, y * 4.5 + 40, dirtSeed) + y * 0.16);
      // By night the small lamp above it and the light of the car behind.
      const lit =
        ambient * 0.94 +
        night * (0.12 + 0.34 * soft(0.5, -0.4, y)) +
        glare.power * Math.exp(-3.2 * ((x - glare.x) ** 2 + 3 * (y - glare.y) ** 2));
      const on = soft(pixel * w, -pixel * w, plate);
      for (let c = 0; c < 3; c++) {
        let value = ground[c]! * (1 - ink) + number[c]! * ink;
        value *= 1 - metal;
        value = value * (1 - mud) + [0.3, 0.25, 0.19][c]! * mud;
        value *= lit;
        const under = c === 0 ? R : c === 1 ? G : B;
        const mixed = under * (1 - on) + value * on;
        if (c === 0) R = mixed;
        else if (c === 1) G = mixed;
        else B = mixed;
      }
    }
    out[0] = R + warm * 0.1;
    out[1] = G;
    out[2] = B;
  };

  let row = 0;
  const finish = () => {
    if (blur > 0.05) smear(rgb, 1 + Math.round(blur * 7));
    if (rain > 0) wash(rgb, rain, r);
    for (let i = 0; i < rgb.length; i += 3) {
      const grain = (r() + r() + r() - 1.5) * noise;
      for (let c = 0; c < 3; c++) {
        // A camera's curve: bright parts run together.
        const v = Math.max(0, rgb[i + c]! + grain);
        rgb[i + c] = v < 0.7 ? v : 0.7 + 0.3 * (1 - Math.exp((0.7 - v) * 3.3));
      }
    }
  };
  return {
    scene,
    rgb,
    corners,
    draw(rows) {
      const last = Math.min(HEIGHT, row + rows);
      for (; row < last; row++)
        for (let u = 0; u < WIDTH; u++) {
          shade(u + 0.5, row + 0.5);
          const at = (row * WIDTH + u) * 3;
          rgb[at] = out[0]!;
          rgb[at + 1] = out[1]!;
          rgb[at + 2] = out[2]!;
        }
      if (row < HEIGHT) return false;
      if (last === HEIGHT && rows > 0) finish();
      return true;
    },
  };
}

/** Blurred along the way the car moves. */
function smear(rgb: Float32Array, reach: number) {
  const line = new Float32Array(WIDTH * 3);
  for (let v = 0; v < HEIGHT; v++) {
    const from = v * WIDTH * 3;
    line.set(rgb.subarray(from, from + WIDTH * 3));
    for (let u = 0; u < WIDTH; u++)
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (let k = 0; k < reach; k++)
          sum += line[Math.min(WIDTH - 1, Math.max(0, u + k - (reach >> 1))) * 3 + c]!;
        rgb[from + u * 3 + c] = sum / reach;
      }
  }
}

/** Streaks of rain, drops on the glass and less contrast. */
function wash(rgb: Float32Array, rain: number, r: () => number) {
  for (let i = 0; i < rgb.length; i++) rgb[i] = rgb[i]! * (1 - 0.3 * rain) + 0.1 * rain;
  const before = rgb.slice();
  for (let n = 0; n < 26 * rain; n++) {
    const cx = r() * WIDTH;
    const cy = r() * HEIGHT;
    const size = 3 + 9 * r() * r();
    for (let v = Math.max(0, Math.ceil(cy - size)); v < Math.min(HEIGHT, cy + size); v++)
      for (let u = Math.max(0, Math.ceil(cx - size)); u < Math.min(WIDTH, cx + size); u++) {
        const d = Math.hypot(u - cx, v - cy) / size;
        if (d > 1) continue;
        // A drop is a small lens: it shows what is round it, upside down.
        const su = Math.min(WIDTH - 1, Math.max(0, Math.round(cx - (u - cx) * 2.4)));
        const sv = Math.min(HEIGHT - 1, Math.max(0, Math.round(cy - (v - cy) * 2.4)));
        for (let c = 0; c < 3; c++)
          rgb[(v * WIDTH + u) * 3 + c] =
            before[(sv * WIDTH + su) * 3 + c]! * (1 - 0.35 * d * d) + 0.1 * (1 - d);
      }
  }
  for (let n = 0; n < 240 * rain; n++) {
    let u = r() * WIDTH * 1.1;
    const from = r() * HEIGHT;
    const long = 10 + 26 * r();
    const light = (0.05 + 0.13 * r()) * rain;
    for (let v = Math.ceil(from); v < Math.min(HEIGHT, from + long); v++, u -= 0.22)
      if (u >= 0 && u < WIDTH)
        for (let c = 0; c < 3; c++) rgb[(v * WIDTH + (u | 0)) * 3 + c]! += light;
  }
}
