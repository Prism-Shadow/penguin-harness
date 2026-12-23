/**
 * What a place is connected with, in every layer of the product, read from the edges. For a
 * capability that is the answer to "where is this in the code": the ways in that lead to it, the
 * libraries it uses, what those rest on in the engine, its commands and its plugins.
 */
import type { MapEdge } from "../../../../docs/map/src/types";
import type { NodeIndex } from "./views/types";

/** True when `id` is `root` or lies inside it. */
export function within(nodes: NodeIndex, id: string, root: string): boolean {
  for (let at: string | null | undefined = id; at != null; at = nodes.get(at)?.parent)
    if (at === root) return true;
  return false;
}

/** By id; empty for an area, which holds its places rather than touching them. */
export function threadOf(
  id: string,
  nodes: NodeIndex,
  edges: readonly MapEdge[],
): ReadonlySet<string> {
  const thread = new Set<string>();
  const node = nodes.get(id);
  if (!node || node.kind === "region" || node.kind === "group") return thread;
  for (const { from, to } of edges) {
    const out = within(nodes, from, id);
    const into = within(nodes, to, id);
    if (out !== into && nodes.has(from) && nodes.has(to)) thread.add(out ? to : from);
  }
  if (node.kind === "capability") {
    // One step on from its libraries, into the engine: what they rest on themselves.
    const libraries = [...thread].filter((other) => nodes.get(other)?.kind === "library");
    for (const { from, to, kind } of edges)
      if (kind === "uses" && libraries.includes(from) && to.startsWith("engine/") && nodes.has(to))
        thread.add(to);
  }
  return thread;
}

/** The nearest of `drawn` that holds `id`, itself included: what stands for it in a view. */
export function standIn(nodes: NodeIndex, drawn: ReadonlySet<string>, id: string): string | null {
  for (let at: string | null | undefined = id; at != null; at = nodes.get(at)?.parent)
    if (drawn.has(at)) return at;
  return null;
}
