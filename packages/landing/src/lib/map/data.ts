/** The Harness Map's data as the page reads it: the world at once, the rest on demand. */
import * as source from "virtual:harness-map";
import type {
  AtlasIndex,
  AtlasWorld,
  MapNode,
  NodeSummary,
  RegionId,
} from "../../../../docs/map/src/types";

export const world = source.world as AtlasWorld;
export const loadIndex = source.loadIndex as () => Promise<AtlasIndex>;
/** Every place of one region in full, with what the detail panel shows. */
export const loadRegion = source.loadRegion as (id: RegionId) => Promise<MapNode[]>;

/** Every place by id. */
export type NodeIndex = ReadonlyMap<string, NodeSummary>;
