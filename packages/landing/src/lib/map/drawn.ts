/** The trees and the features as this page draws them, made once from the map's data. */
import { world } from "./data";
import type { TreeName } from "./address";
import { arrange, featureGroups, openAtFirst, Wiring } from "./wiring";
import type { TreeId } from "./wiring";

export const groups = featureGroups(world.nodes);
export const features = groups.flatMap((group) => group.features);
export const branches = arrange(
  world.trees,
  world.wires,
  features.map(({ id }) => id),
);
export const wiring = new Wiring(branches, world.wires);
export const openFirst = openAtFirst(branches);

/** The tabs that show a tree wired to the features, and the tree each shows. */
export type TreeTab = Exclude<TreeName, "features" | "repositories">;
export const TREE_OF: Readonly<Record<TreeTab, TreeId>> = {
  code: "repo",
  cli: "cli",
  data: "data",
  skills: "skills",
};
export const TAB_OF = Object.fromEntries(
  Object.entries(TREE_OF).map(([tab, tree]) => [tree, tab]),
) as Record<TreeId, TreeTab>;
