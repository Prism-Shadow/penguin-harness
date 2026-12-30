/** The line icon of a place: its own when the atlas names one, else its id's or its kind's. */
import { ICONS } from "../../../../ui/src/components/icons/icons";
import type { IconName } from "../../../../ui/src/components/icons/icons";
import type { NodeKind, NodeSummary } from "../../../../docs/map/src/types";

const BY_ID: Record<string, IconName> = {
  "capabilities/chat": "bubbleLines",
  "capabilities/session": "history",
  "capabilities/a2ui": "layoutGrid",
  "capabilities/world": "globe",
  "capabilities/project": "users",
  "capabilities/agent": "robot",
  "capabilities/model": "cube",
  "capabilities/plugins": "puzzle",
  "capabilities/app-center": "tiles",
  "capabilities/workspace": "folder",
  "capabilities/file-browser": "file",
  "capabilities/terminal": "terminalWindow",
  "capabilities/browser": "appWindow",
  "capabilities/machines": "server",
  "capabilities/trigger": "alarmClock",
  "capabilities/cost": "coin",
  "capabilities/resources": "gauge",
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

/** `path` draws another glyph of the same 24 x 24 set in its stead. */
export function MapIcon({
  name,
  path,
  className,
}: {
  name: IconName;
  path?: string;
  className?: string;
}) {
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
      <path d={path ?? ICONS[name]} />
    </svg>
  );
}
