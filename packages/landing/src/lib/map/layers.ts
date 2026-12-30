/** The layers of the architecture, top to bottom, and the modules in each. */
import type { NodeSummary } from "../../../../docs/map/src/types";
import { world } from "./data";

/** The engine is no capability: it is drawn from the package that holds it. */
export const ENGINE = "engine/core";

export type LayerId = "talk" | "extensions" | "manage" | "tools";

export interface Layer {
  id: LayerId;
  /** The group that names it. */
  group: string;
  modules: readonly NodeSummary[];
}

export const LAYERS: readonly Layer[] = (["talk", "extensions", "manage", "tools"] as const).map(
  (id) => {
    const group = `capabilities/${id}`;
    return { id, group, modules: world.nodes.filter(({ parent }) => parent === group) };
  },
);

const layerOf = new Map(LAYERS.flatMap(({ id, modules }) => modules.map((node) => [node.id, id])));

export const isModule = (id: string): boolean => id === ENGINE || layerOf.has(id);

/** What a module is drawn in; anything that is no module, in the colour of the numbers. */
export function colourOf(id: string | null): string {
  const layer = id === ENGINE ? "tools" : id === null ? undefined : layerOf.get(id);
  return `var(--map-${layer ?? "data"})`;
}
