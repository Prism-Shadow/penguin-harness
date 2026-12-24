/** The four trees and the features as this page draws them, made once from the map's data. */
import { world } from "./data";
import { arrange, featureGroups, openAtFirst, Wiring } from "./wiring";

export const groups = featureGroups(world.nodes);
export const features = groups.flatMap((group) => group.features);
export const branches = arrange(
  world.trees,
  world.wires,
  features.map(({ id }) => id),
);
export const wiring = new Wiring(branches, world.wires);
export const openFirst = openAtFirst(branches);
