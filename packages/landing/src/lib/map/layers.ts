/** The layers of the architecture, in their order, and the modules in each. */
import { world } from "./data";
import { plugins } from "./plugins";
import type { CanvasNode } from "./source";

/** The engine is in no layer. Here it is the package that holds it. */
export const ENGINE = "engine/core";

export type LayerId = "talk" | "extensions" | "builtin" | "manage" | "tools";
/** One that stands around the engine, where what every Agent comes with stands in it. */
export type OuterId = Exclude<LayerId, "builtin">;

export interface Layer {
  id: LayerId;
  /** The group that names it. */
  group: string;
  modules: readonly CanvasNode[];
}

/** A project may have fewer. */
export const LAYERS: readonly Layer[] = (
  ["talk", "extensions", "builtin", "manage", "tools"] as const
)
  .map((id) => {
    const group = `capabilities/${id}`;
    return { id, group, modules: world.nodes.filter(({ parent }) => parent === group) };
  })
  .filter(({ modules }) => modules.length > 0);

const layers = new Map(LAYERS.flatMap(({ id, modules }) => modules.map((node) => [node.id, id])));

export const isModule = (id: string): boolean => id === ENGINE || layers.has(id);

/** The engine is in none. */
export const layerOf = (id: string): LayerId | undefined => layers.get(id);

/** What a module or a plugin is drawn in; an entry of a tree, in the colour of the numbers. */
export function colourOf(id: string | null): string {
  if (id === ENGINE) return "var(--map-engine)";
  if (id !== null && plugins.has(id)) return "var(--map-extensions)";
  return `var(--map-${(id !== null && layers.get(id)) || "data"})`;
}
