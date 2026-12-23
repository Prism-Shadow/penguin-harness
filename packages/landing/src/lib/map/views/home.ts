/** The view a place opens in when its address names none: the one whose question it answers. */
import type { NodeSummary } from "../../../../../docs/map/src/types";
import type { ViewId } from "./types";

/** By the beginning of its id; the longest that fits counts. */
const HOMES: Readonly<Record<string, ViewId>> = {
  scenarios: "architecture",
  entrances: "architecture",
  "entrances/cli/": "code",
  capabilities: "architecture",
  libraries: "code",
  engine: "code",
  // A package of another repository: the module diagram has no box for it.
  "engine/mmsp": "architecture",
  "engine/task": "task",
  "engine/disk": "runtime",
  "engine/update": "release",
  extensions: "ecosystem",
  rules: "conventions",
  "rules/release": "release",
  repositories: "ecosystem",
};

/** Areas the views of their contents do not name; Architecture has a layer for each. */
const LAYERS: ReadonlySet<string> = new Set(["engine", "extensions"]);

export function homeOf({ id }: Pick<NodeSummary, "id">): ViewId {
  if (LAYERS.has(id)) return "architecture";
  const fits = Object.keys(HOMES).filter(
    (start) => id === start || id.startsWith(start.endsWith("/") ? start : `${start}/`),
  );
  const nearest = fits.sort((a, b) => b.length - a.length)[0];
  return nearest === undefined ? "architecture" : HOMES[nearest]!;
}
