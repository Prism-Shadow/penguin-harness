/**
 * What it is made of: six layers, each resting on the ones below, in the form of the Android
 * software stack. The scenarios, the ways in, the capabilities and the libraries come from the
 * atlas as they are; written here is only what an atlas has no word for: which few pieces make up
 * the engine and the system under it, and the lines between layers that no import shows.
 */
import type { AtlasIndex, Text } from "../../../../../docs/map/src/types";
import { threadOf } from "../thread";
import type { NodeIndex, ViewData } from "./types";

const childrenOf = (nodes: NodeIndex, parent: string, kind?: string) =>
  [...nodes.values()]
    .filter((node) => node.parent === parent && (kind === undefined || node.kind === kind))
    .map(({ id }) => id);

export const scenarios = (nodes: NodeIndex) => childrenOf(nodes, "scenarios", "scenario");
export const entrances = (nodes: NodeIndex) => childrenOf(nodes, "entrances", "entrance");
export const capabilityGroups = (nodes: NodeIndex) =>
  childrenOf(nodes, "capabilities", "group").map((id) => ({
    id,
    capabilities: childrenOf(nodes, id, "capability"),
  }));

/** The libraries as people look for them: what a reader sees first, what holds it up last. */
export const LIBRARY_ORDER = [
  "session",
  "agent",
  "project",
  "model",
  "plugin",
  "workbench",
  "workspace",
  "terminal",
  "machine",
  "messaging",
  "organization",
  "agent-api",
  "trace",
  "observability",
  "sandbox",
  "platform",
  "setting",
  "auth",
  "docs",
  "cli",
  "http",
  "db",
  "scope",
  "toolchain",
] as const;

/** In that order; one the list does not know yet comes at the end. */
export function libraries(nodes: NodeIndex): string[] {
  const at = (id: string) => {
    const place = (LIBRARY_ORDER as readonly string[]).indexOf(id.slice("libraries/".length));
    return place < 0 ? LIBRARY_ORDER.length : place;
  };
  return childrenOf(nodes, "libraries", "library").sort((a, b) => at(a) - at(b));
}

/** The packages the rest is built on. The pages and the command stand above, as ways in. */
export const ENGINE = [
  "engine/server",
  "engine/core",
  "engine/amsp",
  "engine/mmsp",
  "engine/a2ui",
  "engine/ui",
  "engine/hmr",
] as const;

/**
 * What the engine stands on, in the words of a person who has not seen the files, each with the
 * library that looks after it.
 */
export const SYSTEM: readonly { id: string; title: Text; library: string }[] = [
  {
    id: "engine/disk/agent-state",
    title: { zh: "Agent 文件夹", en: "Agent folder" },
    library: "libraries/agent",
  },
  { id: "engine/disk/traces", title: { zh: "Trace", en: "Trace" }, library: "libraries/trace" },
  {
    id: "engine/disk/project-config",
    title: { zh: "Project 配置", en: "Project config" },
    library: "libraries/project",
  },
  { id: "engine/disk/web-db", title: { zh: "SQLite", en: "SQLite" }, library: "libraries/db" },
  {
    id: "capabilities/workspace/sandbox",
    title: { zh: "沙箱", en: "Sandbox" },
    library: "libraries/sandbox",
  },
  {
    id: "capabilities/model/connect",
    title: { zh: "模型服务", en: "Model services" },
    library: "libraries/model",
  },
];

/** The plugins that come with it stand here as one box: each has its own place in Ecosystem. */
export const CORE_PLUGINS = "extensions/plugins";
const DELIVERY = "extensions/delivery";
/** Names short enough for a box, where the atlas has a longer one. */
export const EXTENSION_TITLES: Readonly<Record<string, Text>> = {
  [CORE_PLUGINS]: { zh: "内置插件", en: "Built-in plugins" },
  [DELIVERY]: { zh: "怎样装上", en: "Installing" },
};

/** The plugins, what one may carry, and how one gets here. */
export const EXTENSIONS = [
  CORE_PLUGINS,
  "extensions/anatomy/skills",
  "extensions/anatomy/hooks",
  "extensions/anatomy/mcp-servers",
  "extensions/anatomy/workbenches",
  "extensions/anatomy/server-modules",
  DELIVERY,
] as const;

/** Lines no import shows. */
const BEHIND: readonly (readonly [string, string])[] = [
  ["entrances/desktop", "engine/server"],
  ["entrances/web", "engine/server"],
  ["entrances/cli", "engine/server"],
  ["entrances/cli", "libraries/cli"],
  ["entrances/messaging", "libraries/messaging"],
  ["entrances/messaging", "engine/server"],
  ["entrances/api", "libraries/agent-api"],
  ["entrances/api", "engine/amsp"],
  ["entrances/api", "engine/core"],
  ["extensions/anatomy/workbenches", "libraries/workbench"],
  ["capabilities/chat", "engine/disk/traces"],
  ["capabilities/chat", "capabilities/model/connect"],
];
/** The ways in that show every capability. */
const WHOLE = ["entrances/desktop", "entrances/web"] as const;

function near(id: string, nodes: NodeIndex, index: AtlasIndex | null): Iterable<string> {
  const node = nodes.get(id);
  const found = new Set<string>();
  const add = (ids: Iterable<string>) => {
    for (const one of ids) found.add(one);
  };
  const edges = index?.edges ?? [];
  const own = threadOf(id, nodes, edges);
  add(own);
  // A need is carried by what its capabilities are carried by.
  if (node?.kind === "scenario")
    for (const one of own)
      if (nodes.get(one)?.kind === "capability") add(threadOf(one, nodes, edges));
  if (id === CORE_PLUGINS || id === DELIVERY)
    for (const one of childrenOf(nodes, id)) add(threadOf(one, nodes, edges));
  for (const [a, b] of BEHIND) {
    if (a === id) found.add(b);
    if (b === id) found.add(a);
  }
  const all = capabilityGroups(nodes).flatMap(({ capabilities }) => capabilities);
  if ((WHOLE as readonly string[]).includes(id)) add(all);
  if (node?.kind === "capability" || node?.kind === "scenario") add(WHOLE);
  // The system's pieces go with the library that looks after them.
  for (const { id: piece, library } of SYSTEM) {
    if (found.has(library) || library === id) found.add(piece);
    if (piece === id) found.add(library);
  }
  return found;
}

export const architecture: ViewData = {
  places: (nodes) => [
    ...scenarios(nodes),
    ...entrances(nodes),
    ...capabilityGroups(nodes).flatMap(({ capabilities }) => capabilities),
    ...libraries(nodes),
    ...EXTENSIONS,
    ...ENGINE,
    ...SYSTEM.map(({ id }) => id),
  ],
  near,
};
