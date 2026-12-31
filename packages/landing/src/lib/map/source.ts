/**
 * What the canvas and the parts below it are drawn from, whichever project they show. This
 * project's comes from its code (scripts/map-plugin.ts), a reader's from what the kit has measured
 * (map-kit/).
 */
import type { IconName } from "../../../../ui/src/components/icons/icons";
import type {
  AtlasWorld,
  Legend,
  LegendId,
  NodeSummary,
  Reach,
  RepositoryRelation,
  ShippedPlugin,
  Walk,
} from "../../../../docs/map/src/types";
import type { OwnWalk } from "./metrics";

export interface CanvasNode extends NodeSummary {
  icon?: IconName;
  /** A repository: its page. */
  href?: string;
}

export interface CanvasSource {
  /** The groups and their modules, and the repositories. */
  nodes: CanvasNode[];
  legends: Legend[];
  reach: Record<string, Reach>;
  /** The panel of plugins, by its groups in their order. */
  shipped: Record<string, ShippedPlugin[]>;
  relations: RepositoryRelation[];
  /** The repository that the trees are of, and the trees it holds the content of. */
  hub: string;
  fromHub: LegendId[];
  /** Entries to which the trees are unfolded from the start. */
  open: string[];
}

export type Scenario = Omit<NodeSummary, "walk"> & { walk: Walk | OwnWalk };

export interface PartsSource extends Pick<AtlasWorld, "checklist" | "downloads" | "measurement"> {
  scenarios: Scenario[];
}
