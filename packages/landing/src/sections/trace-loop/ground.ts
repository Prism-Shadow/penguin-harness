/** What never changes in the loop's picture: the floor, the road, and all stations at rest. */
import { flat, slab, see, trace } from "./iso";
import type { Outline, Solid, Spot, View } from "./iso";
import type { Palette } from "./palette";
import { along, NAMES } from "./plan";
import type { Plan, Road, Tile } from "./plan";
import { SOURCES } from "./sources";
import {
  big,
  lamp,
  markBox,
  marksOf,
  middle,
  platform,
  ROAD,
  small,
  TILE,
  TILE_TOP,
} from "./stage";
import type { Ctx } from "./stage";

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

/** The way home for a score that is not higher, with an arrow before the platform it ends at. */
function dashes(ctx: Ctx, { view, back, stops, half }: Plan, colour: string) {
  const inside = ({ x, y }: { x: number; y: number }) =>
    NAMES.some(
      (name) => Math.max(Math.abs(x - stops[name][0]), Math.abs(y - stops[name][1])) < half + 0.24,
    );
  let end = back.length;
  while (inside(along(back, end - 0.01))) end -= 0.05;
  ctx.save();
  ctx.lineCap = ctx.lineJoin = "round";
  ctx.lineWidth = Math.max(1.8, view.u * 0.045);
  ctx.strokeStyle = colour;
  ctx.setLineDash([view.u * 0.16, view.u * 0.15]);
  ctx.beginPath();
  for (let s = 0; s <= end; s += 0.05) {
    const { x, y } = along(back, s);
    const at = see(view, x, y, ROAD.height);
    if (s === 0) ctx.moveTo(...at);
    else ctx.lineTo(...at);
  }
  ctx.stroke();
  ctx.setLineDash([]);
  const { x, y, dx, dy } = along(back, end);
  const tip = (out: number, side: number) =>
    see(view, x + dx * out - dy * side, y + dy * out + dx * side, ROAD.height);
  ctx.beginPath();
  ctx.moveTo(...tip(-0.26, 0.19));
  ctx.lineTo(...tip(0, 0));
  ctx.lineTo(...tip(-0.26, -0.19));
  ctx.stroke();
  ctx.restore();
}

export function icon(
  ctx: Ctx,
  view: View,
  tile: Tile,
  path: string,
  solid: boolean,
  colour: string,
) {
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

  road(ctx, view, plan.road, c.road, c.lane);
  dashes(ctx, plan, c.back);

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
