/**
 * The thread of a place: what it touches in every layer of the map, read from the edges. For a
 * capability that is the answer to "where is this in the code": the ways in that lead to it, the
 * libraries it uses, what those rest on in the engine, its commands and its plugins.
 */
import type { MapEdge, NodeSummary } from "../../../../docs/map/src/types";
import { lineBetween } from "./lanes";
import type { Line } from "./lanes";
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

/**
 * Where a line to `id` ends: at its capability, or at the region it lies in. Nearer than that
 * the names light up instead, and nothing runs over the text.
 */
export function postFor(layout: MapLayout, nodes: NodeIndex, id: string): string | null {
  const chain = [];
  for (let at: string | null | undefined = id; at != null; at = nodes.get(at)?.parent)
    chain.unshift(at);
  if (chain[0] !== "capabilities") return chain[0] ?? null;
  return chain[2] !== undefined && layout.places.has(chain[2]) ? chain[2] : null;
}

/**
 * The thread's lines, in world units: from its place, or the region that holds it, to each region
 * and capability it touches. Lines share their way until they part, so a thread reads as one line
 * that branches.
 */
export function threadLines(
  thread: Thread,
  nodes: NodeIndex,
  layout: MapLayout,
  z: number,
): (Line & { key: string })[] {
  const root = postFor(layout, nodes, thread.id);
  if (root === null) return [];
  const ends = new Set([...thread.ids].map((id) => postFor(layout, nodes, id)));
  return [...ends].flatMap((end) => {
    const line = end === null ? null : lineBetween(root, end, layout, z);
    return line ? [{ key: end!, ...line }] : [];
  });
}
