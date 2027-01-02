/** What happens in the loop at one moment, drawn over the floor and the stations at rest. */
import { clamp, mix, smooth } from "../../lib/easing";
import { paintAgent, paintHelper } from "./agent";
import { icon } from "./ground";
import { flat, plate, RISE, see, slab, trace } from "./iso";
import type { Spot, View } from "./iso";
import type { Palette } from "./palette";
import { along, lengthAt, NAMES } from "./plan";
import type { Name, Plan, Road, Strip, Tile } from "./plan";
import { SOURCES } from "./sources";
import {
  lamp,
  markAt,
  markBox,
  MARKS,
  marksOf,
  middle,
  platform,
  ROAD,
  small,
  TAU,
  TILE,
  TILE_TOP,
  TOP,
} from "./stage";
import type { Ctx } from "./stage";
import type { Moment } from "./time";

/** In which Traces something failed and at which mark; the same cases are the ones that failed. */
const FAILED: Readonly<Record<number, number>> = { 1: 5, 3: 7, 5: 4 };
/** What fails after a change that is no better: one case mended, and another broken. */
const STILL_FAILED = new Set([0, 3, 5]);

/** When each helper starts to read, and how long it takes, seconds. */
const PACES = [
  [0, 1.5],
  [0.2, 1.2],
  [0.05, 1.8],
  [0.3, 1.45],
  [0.1, 1.15],
  [0, 1.7],
] as const;
const readBy = (helper: number, seconds: number) => {
  const [start, span] = PACES[helper % PACES.length]!;
  return clamp((seconds - start) / span);
};

/* ---------- Light ---------- */

function light(ctx: Ctx, x: number, y: number, r: number, colour: string, strength: number) {
  if (strength <= 0 || r <= 0) return;
  const fade = ctx.createRadialGradient(x, y, 0, x, y, r);
  fade.addColorStop(0, `rgb(${colour} / ${strength})`);
  fade.addColorStop(1, `rgb(${colour} / 0)`);
  ctx.fillStyle = fade;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
}

function pool(ctx: Ctx, view: View, [x, y]: Spot, z: number, r: number, colour: string, a: number) {
  flat(ctx, view, z, () => light(ctx, x, y, r, colour, a));
}

function dot(ctx: Ctx, x: number, y: number, r: number, colour: string, strength: number) {
  ctx.fillStyle = `rgb(${colour} / ${strength})`;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}

const between = (from: string, to: string, t: number) => {
  const [a, b] = [from, to].map((colour) => colour.split(" ").map(Number));
  return a!.map((value, i) => Math.round(mix(value, b![i]!, t))).join(" ");
};

/** A point on a curve from one place in space to another, which rises on its way. */
function arc(from: readonly number[], to: readonly number[], rise: number, t: number) {
  const at = (i: 0 | 1 | 2) => mix(from[i]!, to[i]!, t);
  return [at(0), at(1), at(2) + Math.sin(t * Math.PI) * rise] as const;
}

/** A line along the floor, drawn as far as `way`. */
function thread(
  ctx: Ctx,
  view: View,
  through: readonly Spot[],
  way: number,
  colour: string,
  strength: number,
) {
  const points = through.map(([x, y]) => see(view, x, y, TOP + 0.05));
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

/* ---------- The stations ---------- */

/** A station at work, with what stands before it: drawn once and shown as strongly as it works. */
export function paintLit(ctx: Ctx, plan: Plan, c: Palette, name: Name) {
  const { view, stops } = plan;
  pool(ctx, view, stops[name], 0, 4.2, c.glow, 0.2);
  platform(ctx, plan, name, c.lit);
  const [px, py] = stops[name];
  for (const tile of name === "explore" ? plan.sources : name === "evolve" ? plan.cases : []) {
    const [x, y] = middle(tile);
    if (x + y < px + py) continue;
    slab(ctx, view, small(tile), TILE.z, TILE.height, c.plate);
    const source = SOURCES[plan.sources.indexOf(tile)];
    if (source) icon(ctx, view, tile, source.path, source.solid === true, c.ink);
    else lamp(ctx, view, tile, c.lamp.off);
  }
}

/** Stations at rest are not dead: now and then a light passes over them. */
function rest(ctx: Ctx, { view, sources, traces, cases }: Plan, c: Palette, scene: Scene) {
  const { heat } = scene.moment;
  /** A wave that comes by every five seconds, later at each tile. */
  const wave = (i: number, offset: number) =>
    Math.max(0, Math.sin(((scene.time + offset - i * 0.32) * TAU) / 5)) ** 4;
  const rim = (tile: Tile, strength: number) => {
    if (strength < 0.02) return;
    trace(ctx, view, small(tile), TILE_TOP);
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = `rgb(${c.glow} / ${0.6 * strength})`;
    ctx.stroke();
    pool(ctx, view, middle(tile), TILE_TOP, tile.w * 0.6, c.glow, 0.16 * strength);
  };
  sources.forEach((tile, i) => rim(tile, wave(i, 0) * (1 - heat.explore)));
  cases.forEach((tile, i) => rim(tile, wave(i, 3.2) * (1 - heat.evolve)));
  traces.forEach((strip, i) => {
    const at = ((scene.time * 0.16 + i * 0.29) % 1) * 1.3 - 0.15;
    for (const mark of marksOf(i)) {
      const near = (1 - heat.review) * clamp(1 - Math.abs(mark.at - at) * 7);
      if (near < 0.05) continue;
      ctx.save();
      ctx.globalAlpha = near * 0.7;
      slab(ctx, view, markBox(strip, mark), TILE_TOP, 0.05, c.read[1]!);
      ctx.restore();
    }
  });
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
      const at = see(view, ...arc(from, to, 0.75, i / 20));
      if (i === 0) ctx.moveTo(...at);
      else ctx.lineTo(...at);
    }
    ctx.strokeStyle = `rgb(${c.glow} / ${0.34 * heat})`;
    ctx.lineWidth = 1;
    ctx.stroke();
    for (let i = 0; i < 6; i++) {
      const t = (time * 0.55 + i / 6 + k * 0.137) % 1;
      const [sx, sy] = see(view, ...arc(from, to, 0.75, t ** 1.3));
      const r = view.u * (0.036 + 0.03 * ((i * 0.618) % 1));
      dot(ctx, sx, sy, r * 2.1, c.glow, 0.14 * heat);
      dot(ctx, sx, sy, r, c.glow, heat * Math.min(1, t * 6));
    }
  }
}

/** Where the failed marks meet, in units of the floor. */
const meeting = ({ stops }: Plan): Spot => [stops.review[0] + 1.1, stops.review[1] + 1.1];

function marks(ctx: Ctx, plan: Plan, c: Palette, { heat, reading, joined }: Moment) {
  const { view } = plan;
  const shown = heat.review;
  const heart = meeting(plan);
  plan.traces.forEach((strip, i) => {
    const at = readBy(i, reading);
    const fail = FAILED[i];
    ctx.save();
    ctx.globalAlpha = shown;
    trace(ctx, view, small(strip), TILE_TOP);
    ctx.strokeStyle = `rgb(${c.glow} / 0.9)`;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    for (const [k, mark] of [...marksOf(i).entries()].toReversed()) {
      if (mark.at > at) continue;
      if (k !== fail) {
        slab(ctx, view, markBox(strip, mark), TILE_TOP, 0.06, c.read[mark.kind]!);
        continue;
      }
      slab(ctx, view, markBox(strip, { ...mark, across: 1 }, 0.05), TILE_TOP, 0.16, c.fail);
      const [sx, sy] = see(view, ...markAt(strip, mark.at), TILE_TOP + 0.1);
      light(ctx, sx, sy, view.u * 0.62, c.alarm, 0.42);
    }
    ctx.restore();
    if (fail === undefined || joined === 0) return;
    const from = markAt(strip, (fail + 0.5) / MARKS);
    const turn: Spot = strip.along === "x" ? [heart[0], from[1]] : [from[0], heart[1]];
    thread(ctx, view, [from, turn, heart], joined, c.alarm, shown);
  });
}

/** What a helper looks like, from its left and from its right: drawn once, shown many times. */
export type Helper = (strip: Strip) => { image: CanvasImageSource; size: number };

/** They come out of the Agent, read one Trace each at their own pace, and go back into it. */
function helpers(ctx: Ctx, plan: Plan, c: Palette, scene: Scene, home: Spot) {
  const { view } = plan;
  const { out, reading } = scene.moment;
  if (out === 0) return;
  plan.traces.forEach((strip, i) => {
    const way = smooth(clamp(out * 1.5 - (i % 3) * 0.16));
    if (way === 0) return;
    const [hx, hy] = markAt(strip, mix(0.02, 0.84, smooth(readBy(i, reading))));
    const wide = (strip.along === "x" ? strip.d : strip.w) / 2;
    const side: Spot = strip.along === "x" ? [0, wide] : [wide, 0];
    const beam = clamp(way * 4 - 3);
    if (beam > 0) {
      const z = TILE_TOP + 0.02;
      const a = see(view, hx - side[0], hy - side[1], z);
      const b = see(view, hx + side[0], hy + side[1], z);
      const up = 0.62 * RISE * view.u;
      const sheet = ctx.createLinearGradient(0, Math.max(a[1], b[1]), 0, Math.min(a[1], b[1]) - up);
      sheet.addColorStop(0, `rgb(${c.glow} / ${0.5 * beam})`);
      sheet.addColorStop(1, `rgb(${c.glow} / 0)`);
      ctx.fillStyle = sheet;
      ctx.beginPath();
      ctx.moveTo(...a);
      ctx.lineTo(...b);
      ctx.lineTo(b[0], b[1] - up);
      ctx.lineTo(a[0], a[1] - up);
      ctx.fill();
      ctx.strokeStyle = `rgb(${c.glow} / ${beam})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(...a);
      ctx.lineTo(...b);
      ctx.stroke();
    }
    const [sx, sy] = see(view, hx, hy, TILE_TOP + 0.74 + 0.04 * Math.sin(scene.time * 2 + i));
    const { image, size } = scene.helper(strip);
    const shown = size * mix(0.2, 1, way);
    ctx.save();
    ctx.globalAlpha = clamp(way * 3);
    ctx.drawImage(
      image,
      mix(home[0], sx, way) - shown / 2,
      mix(home[1], sy, way) - shown / 2,
      shown,
      shown,
    );
    ctx.restore();
  });
}

/** Every case runs again, one after the other. */
function rerun(ctx: Ctx, plan: Plan, c: Palette, { heat, rerun: done, taken, higher }: Moment) {
  const { view, cases } = plan;
  ctx.save();
  cases.forEach((tile, i) => {
    // How long its result has been there, in the time one case takes.
    const since = done * (cases.length + 0.5) - i - 0.5;
    const failed = since > 0 ? !higher && STILL_FAILED.has(i) : FAILED[i] !== undefined;
    const shown = since > 0 ? 1 : 1 - taken;
    if (shown === 0) return;
    ctx.globalAlpha = heat.evolve * shown;
    lamp(ctx, view, tile, failed ? c.lamp.fail : c.lamp.on);
    const burst = since > 0 ? Math.exp(-since * 1.2) : 0;
    const [x, y] = see(view, ...middle(tile), TILE_TOP + 0.15);
    light(ctx, x, y, view.u * (0.75 + 0.5 * burst), failed ? c.alarm : c.glow, 0.42 + 0.4 * burst);
  });
  ctx.restore();
}

/** A barrier across the road; its arm goes up only for a higher score. */
function gate(ctx: Ctx, { view, gate: at }: Plan, c: Palette, { gate: open, heat, ahead }: Moment) {
  const [span, tall] = [ROAD.width / 2 + 0.2, 0.95];
  const busy = heat.evolve > 0.5;
  const across = (by: number): Spot => [at.x + at.across[0] * by, at.y + at.across[1] * by];
  const post = (by: number) => {
    const r = 0.13;
    const [x, y] = across(by);
    slab(ctx, view, plate(x - r, y - r, r * 2, r * 2, r), 0, tall, c.post);
  };
  const line = (from: number, fz: number, to: number, tz: number) => {
    ctx.beginPath();
    ctx.moveTo(...see(view, ...across(from), fz));
    ctx.lineTo(...see(view, ...across(to), tz));
    ctx.stroke();
  };
  ctx.save();
  ctx.lineCap = "round";
  post(-span);
  // The line on the road where it is decided.
  const shut = busy && open < 0.05;
  ctx.strokeStyle =
    open >= 0.05 ? `rgb(${c.glow})` : shut ? `rgb(${c.alarm} / ${0.55 + 0.45 * ahead})` : c.back;
  ctx.lineWidth = view.u * 0.07;
  line(-ROAD.width * 0.42, ROAD.height, ROAD.width * 0.42, ROAD.height);
  const angle = open * 1.35;
  const reach = span * 2 + 0.16;
  const z = tall - 0.16;
  for (const [width, stroke] of [
    [0.2, c.post.top],
    [0.12, open >= 0.05 ? c.accent : shut ? c.fail.top : c.arm],
  ] as const) {
    ctx.lineWidth = view.u * width;
    ctx.strokeStyle = stroke;
    line(span, z, span - Math.cos(angle) * reach, z + (Math.sin(angle) * reach) / 1.1);
  }
  post(span);
  if (shut && ahead > 0) {
    const [x, y] = see(view, at.x, at.y, z);
    light(ctx, x, y, view.u * 1.3, c.alarm, 0.5 * ahead);
  }
  ctx.restore();
}

/** The wake behind the Agent, outside the platforms. */
function wake(ctx: Ctx, plan: Plan, c: Palette, way: Road, at: number, strength: number) {
  if (strength <= 0) return;
  const { view, stops, half } = plan;
  const covered = (x: number, y: number) =>
    NAMES.some(
      (name) => Math.max(Math.abs(x - stops[name][0]), Math.abs(y - stops[name][1])) < half + 0.1,
    );
  const LENGTH = 3.4;
  const PIECES = 24;
  ctx.lineCap = "butt";
  for (let i = 0; i < PIECES; i++) {
    const t = i / PIECES;
    const p = along(way, at - t * LENGTH);
    const q = along(way, at - (t + 1.15 / PIECES) * LENGTH);
    if (covered(p.x, p.y) || covered(q.x, q.y)) continue;
    ctx.strokeStyle = `rgb(${c.glow} / ${(1 - t) ** 2 * strength})`;
    ctx.lineWidth = view.u * 0.16 * (1 - t * 0.6);
    ctx.beginPath();
    ctx.moveTo(...see(view, p.x, p.y, ROAD.height));
    ctx.lineTo(...see(view, q.x, q.y, ROAD.height));
    ctx.stroke();
  }
  for (let i = 0; i < 30; i++) {
    const dice = (i * 0.618034) % 1;
    const { x, y, dx, dy } = along(way, at - dice * LENGTH * 1.25);
    if (covered(x, y)) continue;
    const off = (((i * 0.754878) % 1) - 0.5) * ROAD.width * 0.9;
    const z = ROAD.height + 0.05 + 0.25 * ((i * 0.37) % 1);
    const [sx, sy] = see(view, x - dy * off, y + dx * off, z);
    dot(ctx, sx, sy, view.u * (0.02 + 0.025 * (1 - dice)), c.glow, (1 - dice) * strength);
  }
}

/* ---------- The Agent ---------- */

export interface Scene {
  moment: Moment;
  /** Seconds, for what moves by itself. */
  time: number;
  /** The version the round began with. */
  version: number;
  helper: Helper;
  /** Shows a station at work, as strongly as it works. */
  lit: (name: Name, strength: number) => void;
}

/** Where the Agent is at a moment, in units of the floor, and on which way. */
export function placeOf(plan: Plan, { leg, way, ahead, higher }: Moment) {
  const { road, back, stops, halt } = plan;
  const stop = (name: Name) => lengthAt(road, stops[name]);
  // Before a gate that stays shut it stands for a moment, and then it goes round.
  if (ahead > 0) {
    const at = Math.min(mix(halt * ahead, back.length, leg === 2 ? way : 0), back.length - 1e-6);
    return { ...along(back, at), path: back, at };
  }
  const [from, to] =
    leg === 0
      ? [stop("explore"), stop("review")]
      : leg === 1 || !higher
        ? [stop("review"), stop("evolve")]
        : [stop("evolve"), stop("explore") + road.length];
  const at = mix(from, to, way);
  return { ...along(road, at), path: road, at };
}

/** Draws the moment, and says where the Agent's version is to be written. */
export function paintLife(ctx: Ctx, plan: Plan, c: Palette, scene: Scene): Spot {
  const { moment, time, version } = scene;
  const { view, stops } = plan;
  const { heat, leg, grown, taken, way, ahead } = moment;
  rest(ctx, plan, c, scene);
  for (const name of NAMES) if (heat[name] > 0) scene.lit(name, heat[name]);
  if (heat.explore > 0) dig(ctx, plan, c, heat.explore, time);
  if (heat.review > 0) marks(ctx, plan, c, moment);
  if (heat.evolve > 0) rerun(ctx, plan, c, moment);

  const { path, at, ...here } = placeOf(plan, moment);
  const moving = smooth(clamp(Math.sin(way * Math.PI) * 2.5));
  wake(ctx, plan, c, path, at, moving * (path === plan.back ? 0.5 : 1));

  const onPlatform = Math.max(
    ...NAMES.map((name) => {
      const far = Math.max(Math.abs(here.x - stops[name][0]), Math.abs(here.y - stops[name][1]));
      return 1 - smooth((far - 1.2) / 0.8);
    }),
  );
  const floor = mix(ROAD.height, TOP, onPlatform);
  const level = Math.min(3, version) + (version < 3 ? grown : 0);
  // It takes a breath before it changes, and it is a little larger afterwards.
  const pop = grown > 0 && grown < 1 ? Math.sin(grown * TAU) * -0.06 : 0;
  const under = plan.under[leg === 2 ? "home" : "way"];
  const size =
    plan.agent *
    view.u *
    (1 + 0.05 * (level - 1)) *
    (1 + pop) *
    mix(1, under, smooth(clamp(Math.sin(way * Math.PI) * 3)));
  const [x, base] = see(view, here.x, here.y, floor);
  const y = base - size * 0.4 + Math.sin((time * TAU) / 4) * size * 0.014;
  // It turns into its way: to the right on the two legs out, to the left on the long way home.
  const home =
    leg === 2 || ahead > 0
      ? Math.max(ahead, clamp(way / 0.12)) * (leg === 2 ? clamp((1 - way) / 0.1) : 1)
      : 0;
  const yaw = mix(0.34 * Math.sin(time * 0.5), Math.PI - 0.3, smooth(home));

  const gateBehind = plan.gate.x + plan.gate.y < here.x + here.y;
  if (gateBehind) gate(ctx, plan, c, moment);
  pool(ctx, view, [here.x, here.y], floor + 0.01, plan.agent * 0.42, c.glow, 0.5);
  const change = Math.sin(Math.PI * grown);
  paintAgent(ctx, c, x, y, size, {
    level,
    yaw,
    time,
    flash: 0.6 * Math.sin(Math.PI * taken) + change,
  });
  // Rings of light run up through the body that changes.
  if (change > 0)
    for (const late of [0, 0.22, 0.44]) {
      const up = clamp((grown - late) / 0.56);
      if (up === 0 || up === 1) continue;
      const r = size * 0.6 * Math.sin(Math.PI * (0.18 + 0.64 * up));
      ctx.beginPath();
      ctx.ellipse(x, y + size * (0.5 - up), r, r * 0.42, 0, 0, TAU);
      ctx.strokeStyle = `rgb(${c.glow} / ${Math.sin(Math.PI * up)})`;
      ctx.lineWidth = Math.max(1.5, size * 0.016);
      ctx.stroke();
    }

  // What it carries: first the grains it found, then the one cause.
  if (moment.grains > 0)
    for (let i = 0; i < 7; i++) {
      const angle = time * 1.1 + (i * TAU) / 7;
      const [gx, gy] = [Math.cos(angle) * size * 0.5, Math.sin(angle) * size * 0.16];
      const r = size * (0.02 + 0.01 * ((i * 0.618) % 1));
      dot(ctx, x + gx, y + gy + size * 0.24, r * 2.2, c.glow, 0.22 * moment.grains);
      dot(ctx, x + gx, y + gy + size * 0.24, r, c.glow, moment.grains);
    }
  const met = see(view, ...meeting(plan), TOP + 0.16);
  const begun = clamp((moment.joined - 0.8) * 5);
  if (begun > 0 && leg < 2 + Number(moment.cause > 0) && (moment.cause > 0 || leg === 0)) {
    const held: Spot = [
      x + size * mix(Math.cos(yaw) * 0.26, 0.03, taken),
      y + size * mix(0.3, 0.07, taken),
    ];
    const colour = between(c.alarm, c.glow, moment.mended);
    const shown = leg === 0 ? begun : moment.cause;
    const [cx, cy] = leg === 0 ? [0, 1].map((i) => mix(met[i]!, held[i]!, moment.cause)) : held;
    light(ctx, cx!, cy!, size * mix(0.2, 0.3, taken), colour, 0.75 * shown);
    dot(ctx, cx!, cy!, size * 0.044 * mix(0.6, 1, shown), colour, shown);
    dot(ctx, cx!, cy!, size * 0.018, "255 255 255", 0.9 * shown);
  }
  helpers(ctx, plan, c, scene, [x, y]);
  if (!gateBehind) gate(ctx, plan, c, moment);
  return [x + plan.tag * size * 0.46, y - size * 0.46];
}

/** The picture of one helper, for a strip on the left and one on the right. */
export function helperImages(plan: Plan, c: Palette, dpr: number): Helper {
  const long = plan.traces[0]!.along === "x" ? plan.traces[0]!.w : plan.traces[0]!.d;
  const bird = plan.view.u * mix(0.95, 1.18, clamp(long / 2.5));
  const size = bird * 1.6;
  const draw = (yaw: number) => {
    const image = document.createElement("canvas");
    image.width = image.height = Math.ceil(size * dpr);
    const ctx = image.getContext("2d")!;
    ctx.scale(dpr, dpr);
    paintHelper(ctx, c, size / 2, size / 2, bird, yaw);
    return image;
  };
  const [left, right] = [draw(0.3), draw(Math.PI - 0.3)];
  return (strip) => ({ image: strip.along === "x" ? left : right, size });
}
