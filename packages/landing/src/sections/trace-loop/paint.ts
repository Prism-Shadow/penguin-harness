/**
 * The loop's picture. `paintGround` draws what never changes, `paintLife` what the Agent does on
 * it at one moment.
 */
import { paintAgent, paintHelper } from "./agent";
import { box, flat, plate, RISE, see, slab, trace } from "./iso";
import type { Outline, Solid, Spot, View } from "./iso";
import type { Palette } from "./palette";
import { along, lengthAt, NAMES } from "./plan";
import type { Name, Plan, Road, Strip, Tile } from "./plan";
import { SOURCES } from "./sources";
import { clamp, mix, smooth } from "./time";
import type { Moment } from "./time";

const TAU = Math.PI * 2;
/** Heights, units of the floor. */
const ROAD = { z: 0, height: 0.1, width: 0.84 };
const PLATE = { z: 0.14, height: 0.3, foot: 0.12 };
const TOP = PLATE.z + PLATE.height;
const TILE = { z: 0.2, height: 0.2 };
const TILE_TOP = TILE.z + TILE.height;

type Ctx = CanvasRenderingContext2D;

const big = ({ stops, half }: Plan, name: Name, grow = 0): Outline => {
  const [x, y] = stops[name];
  const side = (half + grow) * 2;
  return plate(x - half - grow, y - half - grow, side, side, 0.42 + grow);
};
const small = ({ x, y, w, d }: Tile) => plate(x, y, w, d, 0.16);
const middle = ({ x, y, w, d }: Tile): Spot => [x + w / 2, y + d / 2];

/* ---------- What never changes ---------- */

function grid(ctx: Ctx, view: View, [cx, cy]: Spot, reach: number, colour: string) {
  flat(ctx, view, 0, () => {
    const fade = ctx.createRadialGradient(cx, cy, reach * 0.2, cx, cy, reach);
    fade.addColorStop(0, `rgb(${colour} / 0.13)`);
    fade.addColorStop(1, `rgb(${colour} / 0)`);
    ctx.strokeStyle = fade;
    ctx.lineWidth = 1 / view.u;
    ctx.beginPath();
    for (let i = -Math.ceil(reach / 1.6); i <= reach / 1.6; i++) {
      const at = i * 1.6;
      ctx.moveTo(cx + at, cy - reach);
      ctx.lineTo(cx + at, cy + reach);
      ctx.moveTo(cx - reach, cy + at);
      ctx.lineTo(cx + reach, cy + at);
    }
    ctx.stroke();
  });
}

/** The soft shadow of a plate on the floor; drawn far outside, so that only the shadow is seen. */
function shade(ctx: Ctx, view: View, outline: Outline, colour: string, blur: number) {
  const away = 20000;
  const scale = ctx.getTransform().a;
  ctx.save();
  ctx.shadowColor = colour;
  ctx.shadowBlur = blur * view.u * scale;
  ctx.shadowOffsetX = away * scale;
  ctx.shadowOffsetY = 0.34 * view.u * scale;
  ctx.fillStyle = "#000";
  trace(ctx, { ...view, ox: view.ox - away }, outline, 0);
  ctx.fill();
  ctx.restore();
}

/** Both edges of a road, as one outline. */
function ribbon({ points }: Road, width: number, closed: boolean) {
  const edge = (side: number) =>
    points.map(([x, y], i): Spot => {
      const a = points[i === 0 ? (closed ? points.length - 2 : 0) : i - 1]!;
      const b = points[i === points.length - 1 ? (closed ? 1 : i) : i + 1]!;
      const far = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [x - ((b[1] - a[1]) / far) * side * width, y + ((b[0] - a[0]) / far) * side * width];
    });
  return [edge(0.5), edge(-0.5)] as const;
}

function road(ctx: Ctx, view: View, way: Road, { top, left, rim }: Solid, lane: string) {
  const [outer, inner] = ribbon(way, ROAD.width, true);
  const line = (edge: readonly Spot[], z: number) =>
    edge.forEach(([x, y], i) => {
      const [sx, sy] = see(view, x, y, z);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    });
  // Its thickness shows below the nearer edge.
  for (const [z, colour] of [
    [0, left],
    [ROAD.height, top],
  ] as const) {
    ctx.beginPath();
    line(outer, z);
    ctx.closePath();
    line(inner, z);
    ctx.closePath();
    ctx.fillStyle = colour;
    ctx.fill("evenodd");
  }
  ctx.strokeStyle = rim;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.beginPath();
  line(way.points, ROAD.height);
  ctx.setLineDash([0.02 * view.u, 0.24 * view.u]);
  ctx.lineCap = "round";
  ctx.lineWidth = Math.max(1.6, 0.045 * view.u);
  ctx.strokeStyle = lane;
  ctx.stroke();
  ctx.setLineDash([]);
}

function icon(ctx: Ctx, view: View, tile: Tile, path: string, solid: boolean, colour: string) {
  const size = tile.w * 0.56;
  const [x, y] = middle(tile);
  flat(ctx, view, TILE_TOP, () => {
    ctx.translate(x - size / 2, y - size / 2);
    ctx.scale(size / 24, size / 24);
    const shape = new Path2D(path);
    ctx.fillStyle = ctx.strokeStyle = colour;
    ctx.lineWidth = 2;
    ctx.lineCap = ctx.lineJoin = "round";
    if (solid) ctx.fill(shape);
    else ctx.stroke(shape);
  });
}

/** What a Trace holds, as marks: their place along the strip, how far across, and which kind. */
const MARKS = 11;
const marksOf = (strip: number) =>
  Array.from({ length: MARKS }, (_, i) => {
    const dice = Math.abs(Math.sin((strip * 31 + i * 17 + 3) * 12.9898) * 43758.5453) % 1;
    return { at: (i + 0.5) / MARKS, across: 0.34 + 0.5 * dice, kind: Math.floor(dice * 97) % 3 };
  });
/** In which Traces something failed, and at which mark. */
const FAILED: Readonly<Record<number, number>> = { 1: 5, 3: 7, 5: 4 };
/** Counted for a strip among `count`: with fewer strips the same share of them fails. */
const failedAt = (strip: number) => FAILED[strip];

/** A mark of a Trace; the end that is read first lies at the big platform. */
function markBox(strip: Strip, { at, across }: { at: number; across: number }, grow = 0) {
  const long = strip.along === "x" ? strip.w : strip.d;
  const wide = strip.along === "x" ? strip.d : strip.w;
  const pad = 0.14;
  const thick = ((long - pad * 2) / MARKS) * 0.56 + grow;
  const from = long - pad - at * (long - pad * 2) - thick / 2;
  const reach = (wide - pad * 2) * across + grow;
  return strip.along === "x"
    ? box(strip.x + from, strip.y + pad - grow / 2, thick, reach)
    : box(strip.x + pad - grow / 2, strip.y + from, reach, thick);
}

export function paintGround(ctx: Ctx, plan: Plan, c: Palette) {
  const { view, stops } = plan;
  const heart: Spot = [
    (stops.explore[0] + stops.review[0] + stops.evolve[0]) / 3,
    (stops.explore[1] + stops.review[1] + stops.evolve[1]) / 3,
  ];
  grid(ctx, view, heart, 11.5, c.grid);
  const tiles = [...plan.sources, ...plan.traces, ...plan.cases];
  for (const name of NAMES) shade(ctx, view, big(plan, name), c.shade, 1.1);
  for (const tile of tiles) shade(ctx, view, small(tile), c.shade, 0.55);

  // The way back, for a score that is not higher: dashed, for it is not the way one hopes for.
  ctx.beginPath();
  plan.back.points.forEach(([x, y], i) => {
    const [sx, sy] = see(view, x, y, ROAD.height);
    if (i === 0) ctx.moveTo(sx, sy);
    else ctx.lineTo(sx, sy);
  });
  ctx.setLineDash([6, 6]);
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = c.lane;
  ctx.stroke();
  ctx.setLineDash([]);
  {
    const end = plan.back.points.at(-1)!;
    const { dx, dy } = along(plan.back, plan.back.length - 0.01);
    const tip = (out: number, side: number) =>
      see(view, end[0] + dx * out - dy * side, end[1] + dy * out + dx * side, ROAD.height);
    ctx.beginPath();
    ctx.moveTo(...tip(-0.22, 0.16));
    ctx.lineTo(...tip(0, 0));
    ctx.lineTo(...tip(-0.22, -0.16));
    ctx.stroke();
  }

  road(ctx, view, plan.road, c.road, c.lane);

  const solids = [
    ...NAMES.map((name) => ({
      depth: stops[name][0] + stops[name][1],
      draw: () => platform(ctx, plan, name, c.plate),
    })),
    ...tiles.map((tile) => {
      const [x, y] = middle(tile);
      return {
        depth: x + y,
        draw: () => slab(ctx, view, small(tile), TILE.z, TILE.height, c.plate),
      };
    }),
  ].sort((a, b) => a.depth - b.depth);
  for (const { draw } of solids) draw();

  plan.sources.forEach((tile, i) => {
    const { path, solid = false } = SOURCES[i]!;
    icon(ctx, view, tile, path, solid, c.ink);
  });
  plan.traces.forEach((strip, i) => {
    for (const mark of marksOf(i).toReversed())
      slab(ctx, view, markBox(strip, mark), TILE_TOP, 0.05, c.unread);
  });
  for (const tile of plan.cases) lamp(ctx, view, tile, c.lamp.off);
}

/** A big platform on its foot. */
function platform(ctx: Ctx, plan: Plan, name: Name, colours: Solid) {
  slab(ctx, plan.view, big(plan, name, 0.14), 0, PLATE.foot, colours);
  slab(ctx, plan.view, big(plan, name), PLATE.z, PLATE.height, colours);
  trace(ctx, plan.view, big(plan, name, -0.16), TOP);
  ctx.strokeStyle = colours.rim;
  ctx.globalAlpha *= 0.55;
  ctx.stroke();
  ctx.globalAlpha /= 0.55;
}

function lamp(ctx: Ctx, view: View, tile: Tile, colours: Solid) {
  const [x, y] = middle(tile);
  const r = tile.w * 0.27;
  slab(ctx, view, plate(x - r, y - r, r * 2, r * 2, r), TILE_TOP, 0.13, colours);
}

/* ---------- What the Agent does ---------- */

function light(ctx: Ctx, x: number, y: number, r: number, colour: string, strength: number) {
  const fade = ctx.createRadialGradient(x, y, 0, x, y, r);
  fade.addColorStop(0, `rgb(${colour} / ${strength})`);
  fade.addColorStop(1, `rgb(${colour} / 0)`);
  ctx.fillStyle = fade;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
}

function pool(ctx: Ctx, view: View, [x, y]: Spot, z: number, r: number, colour: string, a: number) {
  flat(ctx, view, z, () => {
    const fade = ctx.createRadialGradient(x, y, 0, x, y, r);
    fade.addColorStop(0, `rgb(${colour} / ${a})`);
    fade.addColorStop(1, `rgb(${colour} / 0)`);
    ctx.fillStyle = fade;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  });
}

/** A point on a curve from one place in space to another, which rises on its way. */
function arc(from: readonly number[], to: readonly number[], rise: number, t: number) {
  const at = (i: 0 | 1 | 2) => mix(from[i]!, to[i]!, t);
  return [at(0), at(1), at(2) + Math.sin(t * Math.PI) * rise] as const;
}

function dig(ctx: Ctx, plan: Plan, c: Palette, heat: number, time: number) {
  const { view, stops, agent } = plan;
  const to = [...stops.explore, TOP + agent * 0.36];
  for (const [k, tile] of plan.sources.entries()) {
    const from = [...middle(tile), TILE_TOP + 0.1];
    trace(ctx, view, small(tile), TILE_TOP);
    ctx.strokeStyle = `rgb(${c.glow} / ${heat})`;
    ctx.lineWidth = 1.8;
    ctx.stroke();
    pool(ctx, view, middle(tile), TILE_TOP, tile.w * 0.6, c.glow, 0.26 * heat);
    ctx.beginPath();
    for (let i = 0; i <= 20; i++) {
      const [sx, sy] = see(view, ...arc(from, to, 0.75, i / 20));
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.strokeStyle = `rgb(${c.glow} / ${0.34 * heat})`;
    ctx.lineWidth = 1;
    ctx.stroke();
    for (let i = 0; i < 7; i++) {
      const t = (time * 0.55 + i / 7 + k * 0.137) % 1;
      const [sx, sy] = see(view, ...arc(from, to, 0.75, t ** 1.3));
      const r = view.u * (0.036 + 0.03 * ((i * 0.618) % 1));
      light(ctx, sx, sy, r * 2.6, c.glow, 0.3 * heat);
      ctx.fillStyle = `rgb(${c.glow} / ${heat * Math.min(1, t * 6)})`;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, TAU);
      ctx.fill();
    }
  }
}

function review(ctx: Ctx, plan: Plan, c: Palette, moment: Moment, time: number) {
  const { view, stops } = plan;
  const { heat, read, joined } = moment;
  const shown = heat.review;
  if (shown === 0) return;
  const [cx, cy] = stops.review;
  const heart = [cx + 1.1, cy + 1.1, TOP + 0.16] as const;
  plan.traces.forEach((strip, i) => {
    const long = strip.along === "x" ? strip.w : strip.d;
    // Nobody reads exactly as fast as his neighbour.
    const at = clamp(read * (1.25 - 0.06 * ((i * 2) % 5)));
    const fail = failedAt(i);
    ctx.save();
    ctx.globalAlpha = shown;
    trace(ctx, view, small(strip), TILE_TOP);
    ctx.strokeStyle = `rgb(${c.glow} / 0.9)`;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    for (const [k, mark] of [...marksOf(i).entries()].toReversed()) {
      if (mark.at > at) continue;
      const failed = k === fail;
      const colours = failed ? c.fail : c.read[mark.kind]!;
      const wide = failed ? { ...mark, across: 1 } : mark;
      slab(
        ctx,
        view,
        markBox(strip, wide, failed ? 0.05 : 0),
        TILE_TOP,
        failed ? 0.16 : 0.06,
        colours,
      );
      if (!failed) continue;
      const [mx, my] = markAt(strip, mark.at);
      light(ctx, ...see(view, mx, my, TILE_TOP + 0.1), view.u * 0.62, c.alarm, 0.42);
    }
    ctx.restore();
    if (fail !== undefined && joined > 0) {
      const from = markAt(strip, (fail + 0.5) / MARKS);
      const turn: Spot = strip.along === "x" ? [heart[0], from[1]] : [from[0], heart[1]];
      thread(ctx, view, [from, turn, [heart[0], heart[1]]], TOP + 0.05, joined, c.alarm, shown);
    }
    // The helper, over the line it reads, and the sheet of light it reads with.
    const p = mix(0.02, 0.86, at);
    const [hx, hy] = markAt(strip, p);
    const wide = (strip.along === "x" ? strip.d : strip.w) / 2;
    const side: Spot = strip.along === "x" ? [0, wide] : [wide, 0];
    const z = TILE_TOP + 0.02;
    const tall = 0.62;
    const [a, b] = [
      see(view, hx - side[0], hy - side[1], z),
      see(view, hx + side[0], hy + side[1], z),
    ];
    const up = tall * RISE * view.u;
    const sheet = ctx.createLinearGradient(0, Math.max(a[1], b[1]), 0, Math.min(a[1], b[1]) - up);
    sheet.addColorStop(0, `rgb(${c.glow} / ${0.5 * shown})`);
    sheet.addColorStop(1, `rgb(${c.glow} / 0)`);
    ctx.fillStyle = sheet;
    ctx.beginPath();
    ctx.moveTo(...a);
    ctx.lineTo(...b);
    ctx.lineTo(b[0], b[1] - up);
    ctx.lineTo(a[0], a[1] - up);
    ctx.fill();
    ctx.strokeStyle = `rgb(${c.glow} / ${shown})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(...a);
    ctx.lineTo(...b);
    ctx.stroke();
    const [sx, sy] = see(view, hx, hy, TILE_TOP + 0.78 + 0.04 * Math.sin(time * 2 + i));
    ctx.save();
    ctx.globalAlpha = shown;
    paintHelper(
      ctx,
      c,
      sx,
      sy,
      view.u * 1.22 * mix(0.9, 1, long / 2.5),
      strip.along === "x" ? 0.3 : Math.PI - 0.3,
    );
    ctx.restore();
  });
  // All of them have come together: one cause.
  const cause = clamp((joined - 0.8) * 5) * (1 - moment.carried);
  if (cause > 0) {
    const [x, y] = see(view, ...heart);
    light(ctx, x, y, view.u * 0.8 * cause, c.alarm, 0.6 * shown);
    ctx.fillStyle = `rgb(${c.alarm} / ${shown})`;
    ctx.beginPath();
    ctx.arc(x, y, view.u * 0.14 * cause, 0, TAU);
    ctx.fill();
  }
}

/** The middle of a strip at `at` of its length, counted from the big platform. */
const markAt = ({ along: axis, x, y, w, d }: Strip, at: number): Spot =>
  axis === "x"
    ? [x + w - 0.14 - at * (w - 0.28), y + d / 2]
    : [x + w / 2, y + d - 0.14 - at * (d - 0.28)];

/** A line along the floor, drawn as far as `way`. */
function thread(
  ctx: Ctx,
  view: View,
  through: readonly Spot[],
  z: number,
  way: number,
  colour: string,
  strength: number,
) {
  const points = through.map(([x, y]) => see(view, x, y, z));
  const far = points.slice(1).map((p, i) => Math.hypot(p[0] - points[i]![0], p[1] - points[i]![1]));
  const total = far.reduce((sum, part) => sum + part, 0);
  ctx.save();
  ctx.lineJoin = ctx.lineCap = "round";
  ctx.setLineDash([total * way, total]);
  ctx.beginPath();
  points.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  for (const [width, alpha] of [
    [7, 0.18],
    [2.2, 1],
  ] as const) {
    ctx.lineWidth = width;
    ctx.strokeStyle = `rgb(${colour} / ${alpha * strength})`;
    ctx.stroke();
  }
  ctx.restore();
}

function rerun(ctx: Ctx, plan: Plan, c: Palette, { heat, rerun: done }: Moment) {
  const shown = heat.evolve;
  if (shown === 0) return;
  const { view } = plan;
  ctx.save();
  ctx.globalAlpha = shown;
  plan.cases.forEach((tile, i) => {
    const passed = done * plan.cases.length > i + 0.5;
    const before = failedAt(i) === undefined ? "on" : "fail";
    const state = passed ? "on" : done > 0 ? "off" : before;
    lamp(ctx, view, tile, c.lamp[state]);
    if (state === "off") return;
    light(
      ctx,
      ...see(view, ...middle(tile), TILE_TOP + 0.15),
      view.u * 0.75,
      state === "fail" ? c.alarm : c.glow,
      0.42,
    );
  });
  ctx.restore();
}

/** A barrier across the road; its arm goes up only for a higher score. */
function gate(ctx: Ctx, { view, gate: at }: Plan, c: Palette, open: number, heat: number) {
  const [span, tall] = [ROAD.width / 2 + 0.2, 0.95];
  const solid = heat > 0.5 ? c.lit : c.plate;
  const across = (by: number): Spot => [at.x + at.across[0] * by, at.y + at.across[1] * by];
  const post = (by: number) => {
    const r = 0.13;
    const [x, y] = across(by);
    slab(ctx, view, plate(x - r, y - r, r * 2, r * 2, r), 0, tall, solid);
  };
  const line = (from: number, fz: number, to: number, tz: number) => {
    ctx.beginPath();
    ctx.moveTo(...see(view, ...across(from), fz));
    ctx.lineTo(...see(view, ...across(to), tz));
    ctx.stroke();
  };
  post(-span);
  // The line on the road where it is decided.
  ctx.lineCap = "round";
  ctx.strokeStyle = open > 0 ? `rgb(${c.glow} / ${mix(0.5, 1, open)})` : c.lane;
  ctx.lineWidth = view.u * 0.07;
  line(-ROAD.width * 0.42, ROAD.height, ROAD.width * 0.42, ROAD.height);
  const angle = open * 1.35;
  const reach = span * 2 + 0.16;
  const z = tall - 0.16;
  const colour = heat > 0.5 ? (open > 0.05 ? c.accent : c.fail.top) : c.unread.right;
  for (const [width, stroke] of [
    [0.19, heat > 0.5 ? "rgb(255 255 255 / 0.9)" : c.plate.top],
    [0.12, colour],
  ] as const) {
    ctx.lineWidth = view.u * width;
    ctx.strokeStyle = stroke;
    line(span, z, span - Math.cos(angle) * reach, z + (Math.sin(angle) * reach) / 1.1);
  }
  post(span);
}

/** The wake on the road behind the Agent, outside the platforms. */
function wake(ctx: Ctx, plan: Plan, c: Palette, at: number, strength: number) {
  if (strength <= 0) return;
  const { view, stops, half } = plan;
  const covered = (x: number, y: number) =>
    NAMES.some(
      (name) => Math.max(Math.abs(x - stops[name][0]), Math.abs(y - stops[name][1])) < half + 0.1,
    );
  const LENGTH = 3.4;
  ctx.lineCap = "round";
  for (let i = 0; i < 40; i++) {
    const t = i / 40;
    const [p, q] = [
      along(plan.road, at - t * LENGTH),
      along(plan.road, at - (t + 1 / 40) * LENGTH),
    ];
    if (covered(p.x, p.y) || covered(q.x, q.y)) continue;
    ctx.strokeStyle = `rgb(${c.glow} / ${(1 - t) ** 2 * strength})`;
    ctx.lineWidth = view.u * 0.16 * (1 - t * 0.6);
    ctx.beginPath();
    ctx.moveTo(...see(view, p.x, p.y, ROAD.height));
    ctx.lineTo(...see(view, q.x, q.y, ROAD.height));
    ctx.stroke();
  }
  for (let i = 0; i < 34; i++) {
    const dice = (i * 0.618034) % 1;
    const s = at - dice * LENGTH * 1.25;
    const { x, y, dx, dy } = along(plan.road, s);
    if (covered(x, y)) continue;
    const off = (((i * 0.754878) % 1) - 0.5) * ROAD.width * 0.9;
    const [sx, sy] = see(
      view,
      x - dy * off,
      y + dx * off,
      ROAD.height + 0.05 + 0.25 * ((i * 0.37) % 1),
    );
    ctx.fillStyle = `rgb(${c.glow} / ${(1 - dice) * strength})`;
    ctx.beginPath();
    ctx.arc(sx, sy, view.u * (0.02 + 0.025 * (1 - dice)), 0, TAU);
    ctx.fill();
  }
}

export interface Scene {
  moment: Moment;
  /** Seconds, for what moves by itself. */
  time: number;
  /** The version the round began with. */
  version: number;
  /** With which face the version is written. */
  font: string;
}

export function paintLife(
  ctx: Ctx,
  plan: Plan,
  c: Palette,
  { moment, time, version, font }: Scene,
) {
  const { view, stops, road: way, agent } = plan;
  const { heat, leg } = moment;
  for (const name of NAMES) {
    if (heat[name] === 0) continue;
    ctx.save();
    ctx.globalAlpha = heat[name];
    pool(ctx, view, stops[name], 0, 4.2, c.glow, 0.2);
    platform(ctx, plan, name, c.lit);
    for (const tile of [...plan.sources, ...plan.cases]) {
      const [x, y] = middle(tile);
      const [px, py] = stops[name];
      if (Math.hypot(x - px, y - py) > 4 || x + y < px + py) continue;
      slab(ctx, view, small(tile), TILE.z, TILE.height, c.plate);
      const source = SOURCES[plan.sources.indexOf(tile)];
      if (source) icon(ctx, view, tile, source.path, source.solid === true, c.ink);
      else lamp(ctx, view, tile, c.lamp.off);
    }
    ctx.restore();
  }
  if (heat.explore > 0) dig(ctx, plan, c, heat.explore, time);
  review(ctx, plan, c, moment, time);
  rerun(ctx, plan, c, moment);

  const marks = NAMES.map((name) => lengthAt(way, stops[name]));
  const from = marks[leg]!;
  const to = leg === 2 ? marks[0]! + way.length : marks[leg + 1]!;
  const s = mix(from, to, moment.way);
  const here = along(way, s);
  const moving = Math.sin(moment.way * Math.PI);
  wake(ctx, plan, c, s, smooth(clamp(moving * 2.5)));

  const aside = Math.max(
    ...NAMES.map((name) => {
      const [x, y] = stops[name];
      return 1 - smooth(clamp((Math.max(Math.abs(here.x - x), Math.abs(here.y - y)) - 1.2) / 0.8));
    }),
  );
  const ground = mix(ROAD.height, TOP, aside);
  const size = agent * view.u;
  const [x, base] = see(view, here.x, here.y, ground);
  const y = base - size * 0.4;
  // It turns into its way: to the right on the two legs out, to the left on the long way home.
  const home = smooth(
    clamp(moment.leg === 2 ? Math.min(moment.way / 0.12, (1 - moment.way) / 0.08) : 0),
  );
  const yaw = mix(0.34 * Math.sin(time * 0.5), Math.PI - 0.3, home);

  const drawGate = () => gate(ctx, plan, c, moment.gate, heat.evolve);
  const behind = plan.gate.x + plan.gate.y < here.x + here.y;
  if (behind) drawGate();
  pool(ctx, view, [here.x, here.y], ground + 0.01, agent * 0.42, c.glow, 0.5);
  const level = Math.min(3, version) + (version < 3 ? moment.grown : 0);
  paintAgent(ctx, c, x, y, size, {
    level,
    yaw,
    time,
    known: moment.leg === 0 ? moment.dug : 1 - moment.taken,
    cause: moment.carried,
    flash: Math.sin(Math.PI * moment.taken) + Math.sin(Math.PI * moment.grown),
  });
  ctx.font = `600 ${Math.max(14, Math.round(view.u * 0.34))}px ${font}`;
  ctx.fillStyle = c.accent;
  ctx.textAlign = plan.tag > 0 ? "left" : "right";
  ctx.textBaseline = "middle";
  ctx.fillText(
    `v${version + (moment.grown > 0.5 ? 1 : 0)}`,
    x + plan.tag * size * 0.44,
    y - size * 0.46,
  );
  if (!behind) drawGate();
}
