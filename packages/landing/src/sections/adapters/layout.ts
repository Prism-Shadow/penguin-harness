/**
 * Where everything stands on the canvas, in units of the canvas's own width, in two arrangements:
 * across on a wide canvas (chat apps, agent, models), down on a narrow one. The wires are drawn
 * from the agent to every logo; a message travels along the same curve the wire is drawn with.
 *
 * Models stand in two staggered ranks. A wire to the far rank runs straight through the gap
 * between two logos of the near one, clear of their names.
 */
import type { ChatApp, ModelVendor } from "./run";

export interface Point {
  x: number;
  y: number;
}

/** A cubic curve, then a straight run to `to` (of no length for the near ranks). */
export interface Wire {
  from: Point;
  c1: Point;
  c2: Point;
  bend: Point;
  to: Point;
}

export interface Layout {
  width: number;
  height: number;
  /** Side of a logo's tile, and of the agent's. */
  tile: number;
  agentTile: number;
  agent: Point;
  /** Where the logo of the model in use sits on the agent, on the side the models are. */
  slot: Point;
  apps: Readonly<Record<ChatApp, Point>>;
  models: Readonly<Record<ModelVendor, Point>>;
  /** Which way the wires leave the agent, and where those to the far rank run straight. */
  axis: "x" | "y";
  straightFrom: number;
}

export const WIDE: Layout = {
  width: 1104,
  height: 472,
  tile: 56,
  agentTile: 116,
  agent: { x: 470, y: 226 },
  slot: { x: 528, y: 226 },
  apps: {
    feishu: { x: 138, y: 80 },
    telegram: { x: 102, y: 178 },
    wechat: { x: 102, y: 276 },
    qq: { x: 138, y: 374 },
  },
  models: {
    openai: { x: 800, y: 80 },
    anthropic: { x: 830, y: 174 },
    google: { x: 830, y: 268 },
    deepseek: { x: 800, y: 362 },
    qwen: { x: 968, y: 42 },
    moonshot: { x: 1006, y: 134 },
    vllm: { x: 1018, y: 228 },
    minimax: { x: 1006, y: 322 },
    zhipu: { x: 968, y: 416 },
  },
  axis: "x",
  straightFrom: 748,
};

export const NARROW: Layout = {
  width: 358,
  height: 508,
  tile: 48,
  agentTile: 92,
  agent: { x: 179, y: 208 },
  slot: { x: 179, y: 254 },
  apps: {
    feishu: { x: 47, y: 48 },
    telegram: { x: 135, y: 48 },
    wechat: { x: 223, y: 48 },
    qq: { x: 311, y: 48 },
  },
  models: {
    openai: { x: 71, y: 374 },
    anthropic: { x: 143, y: 374 },
    google: { x: 215, y: 374 },
    deepseek: { x: 287, y: 374 },
    qwen: { x: 35, y: 464 },
    vllm: { x: 107, y: 464 },
    minimax: { x: 179, y: 464 },
    moonshot: { x: 251, y: 464 },
    zhipu: { x: 323, y: 464 },
  },
  axis: "y",
  straightFrom: 334,
};

/** Below this the canvas is too narrow for the arrangement across: names would touch wires. */
export const WIDE_FROM = 860;

export function layoutFor(width: number): Layout {
  return width >= WIDE_FROM ? WIDE : NARROW;
}

export function wireTo(layout: Layout, to: Point): Wire {
  const from = layout.agent;
  if (layout.axis === "x") {
    const x = to.x > from.x ? Math.min(to.x, layout.straightFrom) : to.x;
    const middle = (from.x + x) / 2;
    return {
      from,
      c1: { x: middle, y: from.y },
      c2: { x: middle, y: to.y },
      bend: { x, y: to.y },
      to,
    };
  }
  const y = to.y > from.y ? Math.min(to.y, layout.straightFrom) : to.y;
  const middle = (from.y + y) / 2;
  return {
    from,
    c1: { x: from.x, y: middle },
    c2: { x: to.x, y: middle },
    bend: { x: to.x, y },
    to,
  };
}

export function wirePath({ from, c1, c2, bend, to }: Wire): string {
  const at = (p: Point) => `${p.x} ${p.y}`;
  return `M${at(from)}C${at(c1)} ${at(c2)} ${at(bend)}L${at(to)}`;
}

const mix = (a: Point, b: Point, t: number): Point => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});

function curveAt({ from, c1, c2, bend }: Wire, t: number): Point {
  const a = mix(from, c1, t);
  const b = mix(c1, c2, t);
  const c = mix(c2, bend, t);
  return mix(mix(a, b, t), mix(b, c, t), t);
}

const CURVE_SAMPLES = 48;

/** `count + 1` points along a wire, evenly spaced by length, from the agent to the logo. */
export function pointsAlong(wire: Wire, count: number): Point[] {
  const fine = Array.from({ length: CURVE_SAMPLES + 1 }, (_, i) =>
    curveAt(wire, i / CURVE_SAMPLES),
  );
  fine.push(wire.to);
  const reach = [0];
  for (let i = 1; i < fine.length; i++) {
    const a = fine[i - 1]!;
    const b = fine[i]!;
    reach.push(reach[i - 1]! + Math.hypot(b.x - a.x, b.y - a.y));
  }
  const total = reach.at(-1)!;
  let i = 1;
  return Array.from({ length: count + 1 }, (_, n) => {
    const at = (total * n) / count;
    while (i < reach.length - 1 && reach[i]! < at) i++;
    const step = reach[i]! - reach[i - 1]!;
    return mix(fine[i - 1]!, fine[i]!, step === 0 ? 1 : (at - reach[i - 1]!) / step);
  });
}

/** How far under a tile a message still travels: enough for a whole one to be hidden. */
const TUCK = 17;
const TRAVEL_SAMPLES = 40;

/**
 * The stretch of a wire a message travels, from the agent to the logo: from just under one tile's
 * edge to just under the other's, so all of its time is spent in sight.
 */
export function travelAlong(layout: Layout, logo: Point): Point[] {
  const under = (p: Point, tile: Point, side: number) =>
    Math.max(Math.abs(p.x - tile.x), Math.abs(p.y - tile.y)) < side / 2 - TUCK;
  return pointsAlong(wireTo(layout, logo), TRAVEL_SAMPLES).filter(
    (p) => !under(p, layout.agent, layout.agentTile) && !under(p, logo, layout.tile),
  );
}

/** A wire cut into short lengths, from the agent outwards, so it can be drawn one after another. */
export function wireLengths(wire: Wire, count: number): string[] {
  const points = pointsAlong(wire, count * 4);
  return Array.from({ length: count }, (_, n) =>
    points
      .slice(n * 4, n * 4 + 5)
      .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(""),
  );
}
