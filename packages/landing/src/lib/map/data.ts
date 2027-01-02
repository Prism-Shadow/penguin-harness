/** What the map's canvas is drawn from. */
import source from "virtual:harness-map";
import { folded } from "./folded";
import type { CanvasNode, CanvasSource } from "./source";

export const world = source as CanvasSource;

export const trees = world.legends.map(folded);

/** By id. */
export const nodes: ReadonlyMap<string, CanvasNode> = new Map(
  world.nodes.map((node) => [node.id, node]),
);
