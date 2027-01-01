/** What the map's canvas has to know of this project that its content files do not say. */
import type { LegendEntry } from "../../docs/map/src/types";
import type { IconName } from "../../ui/src/components/icons/icons";
import { worldOf } from "../../docs/map/src/world";
import type { CanvasSource } from "../src/lib/map/source";

/** A module has the line icon that the app shows in its sidebar and its tabs. */
const ICONS: Record<string, IconName> = {
  "capabilities/chat": "bubbleLines",
  "capabilities/session": "history",
  "capabilities/a2ui": "layoutGrid",
  "capabilities/world": "paperPlane",
  "capabilities/project": "users",
  "capabilities/agent": "robotPair",
  "capabilities/model": "cube",
  "capabilities/plugins": "puzzle",
  "capabilities/app-center": "tiles",
  "capabilities/workspace": "folder",
  "capabilities/file-browser": "file",
  "capabilities/terminal": "terminalWindow",
  "capabilities/browser": "globe",
  "capabilities/machines": "server",
  "capabilities/mcp": "plug",
  "capabilities/skill": "bookOpen",
  "capabilities/sandbox": "shieldHalf",
  "capabilities/memory": "brain",
  "capabilities/vault": "key",
  "capabilities/agent-api": "angleBrackets",
  "capabilities/trigger": "alarmClock",
  "capabilities/cost": "barChart",
  "capabilities/resources": "pulse",
  "capabilities/backup": "archive",
  "capabilities/search": "search",
  "capabilities/multimodal": "image",
  "repositories/penguin-harness": "cube",
  "repositories/penguin-harness-plugins": "puzzle",
  "repositories/penguin-harness-apps": "tiles",
  "repositories/penguin-harness-rsi-platform": "trophy",
  "repositories/penguin-harness-community": "users",
  "repositories/model-message-stream-protocol": "chainLink",
  "repositories/penguin-harness-benchmark": "target",
};

/** The groups and their modules, and the repositories. */
const isOnCanvas = ({ id, kind }: { id: string; kind: string }) =>
  id.startsWith("capabilities/") || kind === "repository";

/** The id of an Agent's own state in the tree of the data folder. */
function stateIn(entries: readonly LegendEntry[]): string | undefined {
  for (const { id, name, children = [] } of entries) {
    const found = name === "agent_state/" ? id : stateIn(children);
    if (found !== undefined) return found;
  }
  return undefined;
}

export function canvasOf(world: ReturnType<typeof worldOf>): CanvasSource {
  const { nodes, legends, reach, shipped, repositories } = world;
  const state = stateIn(legends.find(({ id }) => id === "data")?.entries ?? []);
  return {
    nodes: nodes.filter(isOnCanvas).map((node) => ({
      ...node,
      icon: ICONS[node.id],
      ...(node.kind === "repository" && {
        href: `https://github.com/Prism-Shadow/${node.title.en}`,
      }),
    })),
    legends,
    reach,
    shipped,
    relations: repositories?.relations ?? [],
    hub: "repositories/penguin-harness",
    // The data files are made where it runs.
    fromHub: ["files", "cli", "skills"],
    open: ["engine/core", ...(state === undefined ? [] : [state])],
  };
}
