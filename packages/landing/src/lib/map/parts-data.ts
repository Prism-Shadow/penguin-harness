/** What the parts below the Harness Map's canvas are drawn from. Read only by their own chunk. */
import source from "virtual:harness-map/parts";
import type { AtlasWorld, NodeSummary, Walk } from "../../../../docs/map/src/types";

export type Scenario = NodeSummary & { walk: Walk };

export const parts = source as Pick<AtlasWorld, "checklist" | "downloads" | "measurement"> & {
  scenarios: Scenario[];
};
