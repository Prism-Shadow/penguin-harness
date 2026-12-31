/** What the Harness Map's canvas is drawn from. */
import source from "virtual:harness-map";
import { folded } from "./folded";
import type { AtlasWorld, NodeSummary, RepositoryRelation } from "../../../../docs/map/src/types";

/** `nodes`: the groups and their modules, and the repositories. */
export const world = source as Pick<AtlasWorld, "nodes" | "legends" | "reach" | "shipped"> & {
  relations: RepositoryRelation[];
};

export const trees = world.legends.map(folded);

/** By id. */
export const nodes: ReadonlyMap<string, NodeSummary> = new Map(
  world.nodes.map((node) => [node.id, node]),
);
