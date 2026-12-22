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
    // Drawn from the selected place outwards, whichever way the edge points.
    const [start, end] = to === thread.id ? [b, a] : [a, b];
    const key = `${start} ${end}`;
    if (lines.has(key)) continue;
    const line = route(layout.places.get(start)!.rect, layout.places.get(end)!.rect, z);
    if (line) lines.set(key, { key, ...line });
  }
  return [...lines.values()];
}

/** One line between two boxes, with corners rounded on screen at scale `z`. */
export function route(a: Rect, b: Rect, z: number): Omit<ThreadLine, "key"> | null {
  const px = (value: number) => value / z;
  const down = b.y >= a.y + a.h - px(1);
  const up = b.y + b.h <= a.y + px(1);
  const inset = Math.min(px(28), b.w / 2);
  if (down || up) {
    const x0 = a.x + a.w / 2;
    const x1 = Math.min(Math.max(x0, b.x + inset), b.x + b.w - inset);
    const y0 = down ? a.y + a.h : a.y;
    const edge = down ? b.y : b.y + b.h;
    const sign = down ? 1 : -1;
    const y1 = edge + sign * px(7);
    const lane = edge - sign * Math.min(px(11), Math.abs(edge - y0) / 2);
    if (Math.abs(x1 - x0) < px(1)) return { d: `M${x0} ${y0}V${y1}`, end: { x: x0, y: y1 } };
    const turn = x1 > x0 ? 1 : -1;
    const r = Math.min(px(8), Math.abs(x1 - x0) / 2, Math.abs(lane - y0), Math.abs(y1 - lane));
    return {
      d:
        `M${x0} ${y0}V${lane - sign * r}Q${x0} ${lane} ${x0 + turn * r} ${lane}` +
        `H${x1 - turn * r}Q${x1} ${lane} ${x1} ${lane + sign * r}V${y1}`,
      end: { x: x1, y: y1 },
    };
  }
  const right = b.x >= a.x + a.w - px(1);
  if (!right && b.x + b.w > a.x + px(1)) return null;
  const y = Math.max(a.y, b.y) + (Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)) / 2;
  const sign = right ? 1 : -1;
  const x0 = (right ? a.x + a.w : a.x) - sign * px(7);
  const x1 = (right ? b.x : b.x + b.w) + sign * px(7);
  return { d: `M${x0} ${y}H${x1}`, end: { x: x1, y } };
}
