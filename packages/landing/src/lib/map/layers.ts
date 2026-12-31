/** The layers of the architecture, in their order, and the modules in each. */
import type { NodeSummary } from "../../../../docs/map/src/types";
import { world } from "./data";
import { plugins } from "./plugins";

/** The engine is no capability: it is drawn from the package that holds it. */
export const ENGINE = "engine/core";

export type LayerId = "talk" | "extensions" | "builtin" | "manage" | "tools";
/** One that stands around the engine, where what every Agent comes with stands in it. */
export type OuterId = Exclude<LayerId, "builtin">;

export interface Layer {
  id: LayerId;
  /** The group that names it. */
  group: string;
  modules: readonly NodeSummary[];
}

export const LAYERS: readonly Layer[] = (
  ["talk", "extensions", "builtin", "manage", "tools"] as const
).map((id) => {
  const group = `capabilities/${id}`;
  return { id, group, modules: world.nodes.filter(({ parent }) => parent === group) };
});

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
