/** The Harness Map's data as the page reads it: the architecture at once, the rest on demand. */
import * as source from "virtual:harness-map";
import type {
  AtlasIndex,
  AtlasWorld,
  MapNode,
  NodeSummary,
  RegionId,
} from "../../../../docs/map/src/types";

/** Drawn below the architecture (parts-data.ts). */
export type PartsData = Pick<AtlasWorld, "repositories" | "checklist" | "measurement" | "nodes">;
/** `nodes`: the groups, their modules and the principles. */
export const world = source.world as Omit<AtlasWorld, Exclude<keyof PartsData, "nodes">>;
export const loadIndex = source.loadIndex as () => Promise<AtlasIndex>;
/** Every place of one region in full, with what the detail panel shows. */
export const loadRegion = source.loadRegion as (id: RegionId) => Promise<MapNode[]>;

/** Every place by id. */
export type NodeIndex = ReadonlyMap<string, NodeSummary>;
