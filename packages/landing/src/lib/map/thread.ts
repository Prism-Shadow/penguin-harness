/**
 * The thread of a place: what it touches in every layer of the map, read from the edges. For a
 * capability that is the answer to "where is this in the code": the ways in that lead to it, the
 * libraries it uses, what those rest on in the engine, its commands and its plugins.
 */
import type { MapEdge, NodeSummary } from "../../../../docs/map/src/types";
import type { Rect } from "./geometry";
import type { MapLayout } from "./layout";
import type { Scene } from "./scene";

export interface Thread {
  id: string;
  /** Every other place on it. */
  ids: ReadonlySet<string>;
  links: { from: string; to: string }[];
}

export type NodeIndex = ReadonlyMap<string, NodeSummary>;

/** True when `id` is `root` or lies inside it. */
export function within(nodes: NodeIndex, id: string, root: string): boolean {
  for (let at: string | null | undefined = id; at != null; at = nodes.get(at)?.parent)
    if (at === root) return true;
  return false;
}

export function threadOf(id: string, nodes: NodeIndex, edges: readonly MapEdge[]): Thread | null {
  const node = nodes.get(id);
  if (!node || node.kind === "region" || node.kind === "group") return null;
  const ids = new Set<string>();
  const links = new Map<string, { from: string; to: string }>();
  const link = (from: string, to: string) => links.set(`${from} ${to}`, { from, to });
  for (const { from, to } of edges) {
    const out = within(nodes, from, id);
    const into = within(nodes, to, id);
    if (out === into || !nodes.has(from) || !nodes.has(to)) continue;
    ids.add(out ? to : from);
    link(out ? id : from, out ? to : id);
  }
  if (node.kind === "capability") {
    // One step on from its libraries, into the engine: what they rest on themselves.
    const libraries = [...ids].filter((other) => nodes.get(other)?.kind === "library");
    for (const { from, to, kind } of edges) {
      if (kind !== "uses" || !libraries.includes(from) || !to.startsWith("engine/")) continue;
      if (!nodes.has(to)) continue;
      ids.add(to);
      link(from, to);
    }
  }
  if (ids.size === 0) return null;
  return { id, ids, links: [...links.values()] };
}

/** The place standing for `id` on screen: itself, or the closed place that holds it. */
export function standIn(scene: Scene, nodes: NodeIndex, id: string): string | null {
  const faces = new Map(scene.seen.map((seen) => [seen.id, seen.face]));
  for (let at: string | null | undefined = id; at != null; at = nodes.get(at)?.parent)
    if (faces.has(at)) return at;
  return null;
}

/**
 * The place standing for `id` at scale `z`, on screen or off it: itself, or the closed one that
 * holds it. null where the map has no place for it.
 */
export function shownAt(layout: MapLayout, nodes: NodeIndex, id: string, z: number): string | null {
  let shown: string | null = null;
  for (let at: string | null | undefined = id; at != null; at = nodes.get(at)?.parent) {
    const place = layout.places.get(at);
    if (place && (shown === null || z < place.opensAt)) shown = at;
  }
  return shown;
}

/** The lit places each closed place on screen holds, shown by name inside it. */
export function litInside(scene: Scene, nodes: NodeIndex, thread: Thread): Map<string, string[]> {
  const inside = new Map<string, string[]>();
  const closed = new Set(scene.seen.filter(({ face }) => face !== "open").map(({ id }) => id));
  for (const id of thread.ids) {
    const at = standIn(scene, nodes, id);
    if (at !== null && at !== id && closed.has(at)) inside.set(at, [...(inside.get(at) ?? []), id]);
  }
  return inside;
}

export interface ThreadLine {
  key: string;
  d: string;
  /** Where it arrives, in world units. */
  end: { x: number; y: number };
}

/**
 * The thread's lines between the places on screen, in world units. They run along the gaps:
 * straight down (or up) from the place, along the border of the region they go to, and in. Lines
 * to the same row share their way until they part, so a thread reads as one line that branches.
 */
export function threadLines(
  thread: Thread,
  scene: Scene,
  nodes: NodeIndex,
  layout: MapLayout,
  z: number,
): ThreadLine[] {
  const lines = new Map<string, ThreadLine>();
  for (const { from, to } of thread.links) {
    const a = standIn(scene, nodes, from);
    const b = standIn(scene, nodes, to);
    if (a === null || b === null || a === b) continue;
    if (within(nodes, a, b) || within(nodes, b, a)) continue;
    // In a stack of layers a line would run behind the places between; which side they are on
    // already says who rests on whom.
    if (nodes.get(a)!.parent === nodes.get(b)!.parent && nodes.get(a)!.layer !== undefined)
      continue;
    // Drawn from the selected place outwards, whichever way the edge points; and all the way from
    // it while the step before is only a name inside a closed region.
    const whole = layout.places.get(a)!.depth === 0 && layout.places.get(b)!.depth === 0;
    const root = whole ? standIn(scene, nodes, thread.id) : null;
    if (whole && (root === null || root === a || root === b)) continue;
    const [start, end] = whole ? [root!, b] : to === thread.id ? [b, a] : [a, b];
    const key = `${start} ${end}`;
    if (lines.has(key)) continue;
    if (hidden(start, layout.places.get(end)!.rect, layout)) continue;
    const line = lineBetween(start, end, layout, z);
    if (line) lines.set(key, { key, ...line });
  }
  // A line to an open place means one inside it is off screen: said once is enough where another
  // line already goes that way.
  const open = new Set(scene.seen.filter(({ face }) => face === "open").map(({ id }) => id));
  const ends = [...lines.keys()].map((key) => key.split(" ")[1]!);
  const further = (end: string) =>
    ends.some((other) => other !== end && other.split("/")[0] === end.split("/")[0]);
  return [...lines.values()].filter(({ key }) => {
    const end = key.split(" ")[1]!;
    return !open.has(end) || !further(end);
  });
}

/** A line from place `start` to place `end` that keeps to the gaps. */
export function lineBetween(
  start: string,
  end: string,
  layout: MapLayout,
  z: number,
): Omit<ThreadLine, "key"> | null {
  const { rect: a } = layout.places.get(start)!;
  const { rect: b } = layout.places.get(end)!;
  // On a phone the regions lie one under the other: the way past them is the map's own margin,
  // on the side the place is nearer to.
  if (layout.size.h > layout.size.w && start.split("/")[0] !== end.split("/")[0]) {
    const left = a.x + a.w / 2 < layout.size.w / 2;
    return route(a, b, z, left ? 8 / z : layout.size.w - 8 / z, 0);
  }
  return route(a, b, z, gutterFor(start, b, layout));
}

/** True when a level line from `start` to `goal` would run behind its own siblings. */
function hidden(start: string, goal: Rect, layout: MapLayout): boolean {
  const { rect: a, parent } = layout.places.get(start)!;
  if (parent === null || goal.y >= a.y + a.h || goal.y + goal.h <= a.y) return false;
  const right = goal.x >= a.x + a.w;
  return layout.places.get(parent)!.children.some((id) => {
    const { rect: b } = layout.places.get(id)!;
    if (id === start || b.y >= a.y + a.h || b.y + b.h <= a.y) return false;
    return right ? b.x > a.x && b.x < goal.x : b.x < a.x && b.x >= goal.x + goal.w;
  });
}

/**
 * Where a line from `start` to `goal` can run past the siblings in its way: the middle of the gap
 * beside `start`. undefined when nothing lies between, and it may leave straight. A capability's
 * lines always take the gap, so the ways up and down are one, clear of the headings.
 */
export function gutterFor(start: string, goal: Rect, layout: MapLayout): number | undefined {
  const place = layout.places.get(start)!;
  const { rect: a } = place;
  const siblings = place.parent === null ? [] : layout.places.get(place.parent)!.children;
  const down = goal.y >= a.y + a.h;
  let beside: number | undefined;
  let blocked = place.parent !== null && layout.places.get(place.parent)!.parent === "capabilities";
  for (const id of siblings) {
    if (id === start) continue;
    const { rect: b } = layout.places.get(id)!;
    const inColumn = b.x < a.x + a.w && a.x < b.x + b.w;
    if (inColumn && (down ? b.y >= a.y + a.h && b.y < goal.y : b.y < a.y && b.y >= goal.y))
      blocked = true;
    const inRow = b.y < a.y + a.h && a.y < b.y + b.h;
    if (!inRow) continue;
    const right = b.x >= a.x + a.w;
    const middle = right ? (a.x + a.w + b.x) / 2 : (b.x + b.w + a.x) / 2;
    if (beside === undefined || Math.abs(middle - a.x - a.w / 2) < Math.abs(beside - a.x - a.w / 2))
      beside = middle;
  }
  if (!blocked) return undefined;
  // Alone in its row: the gap beside what holds it.
  return beside ?? (place.parent === null ? undefined : besideRow(place.parent, layout));
}

/** The middle of the gap right of a place, or left of it for the last in its row. */
function besideRow(id: string, layout: MapLayout): number | undefined {
  const { rect: a, parent } = layout.places.get(id)!;
  if (parent === null) return undefined;
  const row = layout.places
    .get(parent)!
    .children.map((other) => layout.places.get(other)!.rect)
    .filter((b) => b !== a && b.y < a.y + a.h && a.y < b.y + b.h);
  const right = row.filter((b) => b.x > a.x).map((b) => b.x);
  if (right.length > 0) return (a.x + a.w + Math.min(...right)) / 2;
  const left = row.map((b) => b.x + b.w);
  return left.length > 0 ? (Math.max(...left) + a.x) / 2 : undefined;
}

/**
 * One line between two boxes, with corners rounded on screen at scale `z`. It leaves `a` from its
 * top or bottom, or with a `gutter` from its side into that gap, and enters `b` from the edge
 * that faces it, at least `corner` px from its corners.
 */
export function route(
  a: Rect,
  b: Rect,
  z: number,
  gutter?: number,
  corner = 28,
): Omit<ThreadLine, "key"> | null {
  const px = (value: number) => value / z;
  const down = b.y >= a.y + a.h - px(1);
  const up = b.y + b.h <= a.y + px(1);
  const inset = Math.min(px(corner), b.w / 2);
  if (down || up) {
    const x0 = gutter ?? a.x + a.w / 2;
    const x1 = Math.min(Math.max(x0, b.x + inset), b.x + b.w - inset);
    const y0 = down ? a.y + a.h : a.y;
    const edge = down ? b.y : b.y + b.h;
    const sign = down ? 1 : -1;
    const y1 = edge + sign * px(7);
    const lane = edge - sign * Math.min(px(11), Math.abs(edge - y0) / 2);
    const path = new Path(px(8));
    if (gutter === undefined) path.to(x0, y0);
    else path.to(gutter > a.x ? a.x + a.w : a.x, a.y + a.h / 2).to(x0, a.y + a.h / 2, true);
    if (Math.abs(x1 - x0) >= px(1)) path.to(x0, lane).to(x1, lane);
    return { d: path.to(x1, y1).toString(), end: { x: x1, y: y1 } };
  }
  const right = b.x >= a.x + a.w - px(1);
  if (!right && b.x + b.w > a.x + px(1)) return null;
  const y = Math.max(a.y, b.y) + (Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)) / 2;
  const sign = right ? 1 : -1;
  const x0 = (right ? a.x + a.w : a.x) - sign * px(7);
  const x1 = (right ? b.x : b.x + b.w) + sign * px(7);
  return { d: `M${x0} ${y}H${x1}`, end: { x: x1, y } };
}

/** A path of straight runs whose corners are rounded by up to `radius`. */
class Path {
  private points: [x: number, y: number, sharp: boolean][] = [];
  constructor(private radius: number) {}
  /** `sharp`: the ways up and down part here, and two round corners would leave a notch. */
  to(x: number, y: number, sharp = false): this {
    this.points.push([x, y, sharp]);
    return this;
  }
  toString(): string {
    const n = (value: number) => Math.round(value * 100) / 100;
    return this.points
      .map(([x, y, sharp], index, all) => {
        const before = all[index - 1];
        const after = all[index + 1];
        if (!before) return `M${n(x)} ${n(y)}`;
        if (!after || sharp) return `L${n(x)} ${n(y)}`;
        const near = ([px, py]: readonly [number, number, boolean]): [number, number] => {
          const length = Math.hypot(px - x, py - y);
          const k = length === 0 ? 0 : Math.min(this.radius, length / 2) / length;
          return [x + (px - x) * k, y + (py - y) * k];
        };
        const [ax, ay] = near(before);
        const [bx, by] = near(after);
        return `L${n(ax)} ${n(ay)}Q${n(x)} ${n(y)} ${n(bx)} ${n(by)}`;
      })
      .join("");
  }
}
