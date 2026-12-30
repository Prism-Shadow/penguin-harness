/** The line icon of a place: its own when the atlas names one, else its id's or its kind's. */
import { ICONS } from "../../../../ui/src/components/icons/icons";
import type { IconName } from "../../../../ui/src/components/icons/icons";
import type { NodeKind, NodeSummary } from "../../../../docs/map/src/types";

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
  "capabilities/trigger": "alarmClock",
  "capabilities/cost": "barChart",
  "capabilities/resources": "pulse",
  "capabilities/search": "search",
  "capabilities/multimodal": "image",
  "capabilities/multimodal/i2t": "eye",
  "capabilities/multimodal/t2i": "image",
  "capabilities/multimodal/t2v": "play",
  "capabilities/multimodal/t2s": "speaker",
  "capabilities/multimodal/s2t": "microphone",
  "capabilities/multimodal/t2t": "penLine",
  "engine/core": "refresh",
  "repositories/penguin-harness": "cube",
  "repositories/penguin-harness-plugins": "puzzle",
  "repositories/penguin-harness-apps": "tiles",
  "repositories/penguin-harness-rsi-platform": "trophy",
  "repositories/penguin-harness-community": "users",
  "repositories/model-message-stream-protocol": "chainLink",
  "repositories/penguin-harness-benchmark": "target",
};

const BY_KIND: Partial<Record<NodeKind, IconName>> = {
  command: "terminalPrompt",
  library: "bookOpen",
  package: "cube",
  plugin: "puzzle",
  repository: "gitBranch",
};

export function iconOf(node: NodeSummary): IconName | null {
  if (node.icon && node.icon in ICONS) return node.icon as IconName;
  return BY_ID[node.id] ?? BY_KIND[node.kind] ?? null;
}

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
  const icon = iconOf(node);
  return icon && <MapIcon name={icon} />;
}
