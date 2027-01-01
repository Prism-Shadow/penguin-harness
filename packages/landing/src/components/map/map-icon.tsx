/** The line icons of the modules and the repositories. */
import { ICONS } from "../../../../ui/src/components/icons/icons";
import type { IconName } from "../../../../ui/src/components/icons/icons";
import type { NodeSummary } from "../../../../docs/map/src/types";

/** A module has the line icon that the app shows in its sidebar and its tabs. */
const BY_ID: Record<string, IconName> = {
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

export function MapIcon({ name, className }: { name: IconName; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d={ICONS[name]} />
    </svg>
  );
}

export function NodeIcon({ node }: { node: NodeSummary }) {
  const icon = BY_ID[node.id];
  return icon && <MapIcon name={icon} />;
}
