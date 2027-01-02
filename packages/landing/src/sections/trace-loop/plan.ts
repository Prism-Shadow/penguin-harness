/**
 * The plan of the loop, in units of the floor: where its three platforms stand, what stands round
 * them, and the closed road the Agent takes. One plan for a wide box and one for a tall one.
 */
import type { Spot, View } from "./iso";

/** A small platform: its corner, its size, and for a Trace the end that is at the big platform. */
export interface Tile {
  x: number;
  y: number;
  w: number;
  d: number;
}
export interface Strip extends Tile {
  along: "x" | "y";
}
export type Name = "explore" | "review" | "evolve";
export const NAMES: readonly Name[] = ["explore", "review", "evolve"];

export interface Plan {
  view: View;
  stops: Record<Name, Spot>;
  /** Half of a big platform's side. */
  half: number;
  road: Road;
  /** The way home when the score is not higher: round the gate, and beside the road. */
  back: Road;
  /** How far along either way home the Agent stands before the gate. */
  halt: number;
  sources: Tile[];
  traces: Strip[];
  cases: Tile[];
  /** Where the barrier stands, and the way across the road there. */
  gate: { x: number; y: number; across: Spot };
  /** Where each name is written, px of the box, and from which side it runs. */
  words: Record<Name, { x: number; y: number; align: "left" | "right" | "center" }>;
  /** The size of the Agent, units of the floor, and its share on the ways out and on the way home. */
  agent: number;
  under: { way: number; home: number };
  /** On which side of it its version is written: 1 right, -1 left. */
  tag: 1 | -1;
}

export interface Road {
  points: Spot[];
  /** The length up to each point. */
  lengths: number[];
  length: number;
}

/** A line through `corners` with each of them rounded by its own radius. */
export function roadOf(corners: readonly (readonly [number, number, number])[], closed: boolean) {
  const points: Spot[] = [];
  const n = corners.length;
  corners.forEach(([x, y, radius], i) => {
    const before = corners[(i + n - 1) % n]!;
    const after = corners[(i + 1) % n]!;
    if (!closed && (i === 0 || i === n - 1)) return void points.push([x, y]);
    const toward = ([px, py]: readonly [number, number, number]): Spot => {
      const [dx, dy] = [px - x, py - y];
      const far = Math.hypot(dx, dy);
      const reach = Math.min(radius, far / 2);
      return [x + (dx / far) * reach, y + (dy / far) * reach];
    };
    const [a, b] = [toward(before), toward(after)];
    for (let k = 0; k <= 16; k++) {
      const t = k / 16;
      const s = 1 - t;
      points.push([
        s * s * a[0] + 2 * s * t * x + t * t * b[0],
        s * s * a[1] + 2 * s * t * y + t * t * b[1],
      ]);
    }
  });
  if (closed) points.push(points[0]!);
  const lengths = [0];
  for (let i = 1; i < points.length; i++) {
    const [p, q] = [points[i - 1]!, points[i]!];
    lengths.push(lengths[i - 1]! + Math.hypot(q[0] - p[0], q[1] - p[1]));
  }
  return { points, lengths, length: lengths.at(-1)! } satisfies Road;
}

/** The place `at` along a road, and which way it goes there. */
export function along({ points, lengths, length }: Road, at: number) {
  const s = ((at % length) + length) % length;
  let i = 1;
  while (i < lengths.length - 1 && lengths[i]! < s) i++;
  const [p, q] = [points[i - 1]!, points[i]!];
  const far = lengths[i]! - lengths[i - 1]! || 1;
  const t = (s - lengths[i - 1]!) / far;
  return {
    x: p[0] + (q[0] - p[0]) * t,
    y: p[1] + (q[1] - p[1]) * t,
    dx: (q[0] - p[0]) / far,
    dy: (q[1] - p[1]) / far,
  };
}

/** Where along the road a spot is, to the nearest of its points. */
export function lengthAt({ points, lengths }: Road, [x, y]: Spot) {
  let best = 0;
  let near = Infinity;
  points.forEach(([px, py], i) => {
    const far = Math.hypot(px - x, py - y);
    if (far < near) [near, best] = [far, lengths[i]!];
  });
  return best;
}

const HALF = 1.6;

/** Places along the sides of a platform, each row moved by its `shift`. */
function around(
  [cx, cy]: Spot,
  sides: readonly { side: "-x" | "+x" | "-y" | "+y"; count: number; shift?: number }[],
  { size, gap, step }: { size: number; gap: number; step: number },
): Tile[] {
  return sides.flatMap(({ side, count, shift = 0 }) =>
    Array.from({ length: count }, (_, i) => {
      const off = (i - (count - 1) / 2) * step - size / 2 + shift;
      const out = HALF + gap;
      const places = {
        "-x": [cx - out - size, cy + off],
        "+x": [cx + out, cy + off],
        "-y": [cx + off, cy - out - size],
        "+y": [cx + off, cy + out],
      } as const;
      const [x, y] = places[side];
      return { x, y, w: size, d: size };
    }),
  );
}

function strips([cx, cy]: Spot, perSide: number, length: number, width: number, step: number) {
  const out = HALF + 0.28;
  return (["x", "y"] as const).flatMap((axis) =>
    Array.from({ length: perSide }, (_, i): Strip => {
      const off = (i - (perSide - 1) / 2) * step - width / 2;
      return axis === "x"
        ? { along: "x", x: cx - out - length, y: cy + off, w: length, d: width }
        : { along: "y", x: cx + off, y: cy - out - length, w: width, d: length };
    }),
  );
}

/** From left to right over the back: the road is a square seen from its corner. */
export function widePlan(width: number, height: number): Plan {
  const W = 6.9;
  /** How far outside the road the way home without a new version runs. */
  const OUT = 0.98;
  const u = Math.min(width / 24.8, height / 12.9);
  const view: View = { u, ox: width / 2, oy: height / 2 - (W / 2 - 2.15) * u };
  const stops = { explore: [0, W], review: [0, 0], evolve: [W, 0] } as const;
  const mid = view.oy + (W / 2) * u;
  /** The edges of the page's text. */
  const side = Math.max(24, (width - 1184) / 2);
  return {
    view,
    stops,
    half: HALF,
    road: roadOf(
      [
        [0, W, 0],
        [0, 0, 0],
        [W, 0, 0],
        [W, W, 2.6],
      ],
      true,
    ),
    back: roadOf(
      [
        [W, 0, 0],
        [W, 1.98, 0.5],
        [W + OUT, 1.98, 0.6],
        [W + OUT, W + OUT, 3],
        [0, W + OUT, 0.8],
        [0, W, 0],
      ],
      false,
    ),
    halt: 1.5,
    sources: around(
      stops.explore,
      [
        { side: "-x", count: 3, shift: 0.35 },
        { side: "+y", count: 2 },
      ],
      { size: 1, gap: 0.3, step: 1.2 },
    ),
    traces: strips(stops.review, 3, 2.5, 0.72, 1.12),
    cases: around(
      stops.evolve,
      [
        { side: "-y", count: 3, shift: 1.12 },
        { side: "+x", count: 3, shift: 0.1 },
      ],
      { size: 0.84, gap: 0.28, step: 1.12 },
    ),
    gate: { x: W, y: 2.55, across: [1, 0] },
    words: {
      explore: { x: side, y: mid + 2.45 * u, align: "left" },
      review: { x: view.ox, y: view.oy + 2.2 * u, align: "center" },
      evolve: { x: width - side, y: mid + 2.45 * u, align: "right" },
    },
    agent: 3.2,
    under: { way: 1, home: 0.66 },
    tag: 1,
  };
}

/** From the top down, and back along the left edge: a wide road would be a small one on a phone. */
export function tallPlan(width: number, height: number): Plan {
  const [B, C] = [6.6, 13.1];
  const LEFT = 2.2;
  const INSIDE = 1.62;
  const u = Math.min(width / 10.6, height / 19.9);
  const view: View = { u, ox: width / 2 + 0.35 * u, oy: 3.6 * u };
  const stops = { explore: [0, 0], review: [B, B], evolve: [C, C] } as const;
  const words = (at: number) => ({
    x: width - 16,
    y: view.oy + (at + 1.5) * u,
    align: "right" as const,
  });
  const up = C - 2.5;
  return {
    view,
    stops,
    half: HALF,
    road: roadOf(
      [
        [0, 0, 0],
        [B, B, 0],
        [C, C, 0],
        [C - LEFT, C + LEFT, 1.4],
        [-LEFT, LEFT, 1.4],
      ],
      true,
    ),
    back: roadOf(
      [
        [C, C, 0],
        [C - 1.25, C + 1.25, 0.6],
        [up + 0.3 - INSIDE, up + 0.3 + INSIDE, 1],
        [-INSIDE, INSIDE, 1],
        [0, 0, 0],
      ],
      false,
    ),
    halt: 0.9,
    sources: around(
      stops.explore,
      [
        { side: "-x", count: 2 },
        { side: "-y", count: 3 },
      ],
      { size: 0.92, gap: 0.2, step: 1.06 },
    ),
    traces: strips(stops.review, 2, 1.4, 0.72, 0.98),
    cases: around(
      stops.evolve,
      [
        { side: "-y", count: 3, shift: 0.85 },
        { side: "+x", count: 3, shift: 0.1 },
      ],
      { size: 0.74, gap: 0.2, step: 1.02 },
    ),
    gate: { x: up - LEFT, y: up + LEFT, across: [Math.SQRT1_2, -Math.SQRT1_2] },
    words: { explore: words(0), review: words(B), evolve: words(C) },
    agent: 2.7,
    under: { way: 0.62, home: 0.62 },
    tag: -1,
  };
}
