/**
 * Canonical architecture layer catalog (L0 -> L1 -> L2 -> L3 -> L4) and theoretical dependency
 * graph, shared by both the Markdown reference generator and the docs site UI.
 */
export type ArchLayerId = "L0" | "L1" | "L2" | "L3" | "L4";

export interface ArchLayerGroup {
  readonly id: ArchLayerId;
  readonly title: string;
  readonly sub: string;
  readonly packages: readonly string[];
}

export const ARCH_LAYER_GROUPS: readonly ArchLayerGroup[] = [
  { id: "L0", title: "L0", sub: "HMR", packages: ["hmr"] },
  {
    id: "L1",
    title: "L1",
    sub: "Base (8)",
    packages: ["db", "events", "net", "scope", "setting", "auth", "http", "plugin-host"],
  },
  {
    id: "L2",
    title: "L2",
    sub: "Infra",
    packages: ["peer", "bootstrap", "terminal", "sandbox", "workspace", "trace", "observability", "model"],
  },
  {
    id: "L3",
    title: "L3",
    sub: "Domains",
    packages: ["session", "agent", "agent-api", "project", "workbench"],
  },
  {
    id: "L4",
    title: "L4",
    sub: "Distro",
    packages: ["messaging", "organization", "plugin", "platform"],
  },
];

export const ARCH_PACKAGE_IDS: readonly string[] = ARCH_LAYER_GROUPS.flatMap((g) => [...g.packages]);

/** Theoretical downward dependencies (L4 -> L3 -> L2 -> L1 -> L0). */
export const THEORY_DEPS: Readonly<Record<string, readonly string[]>> = {
  hmr: [],
  db: [],
  events: [],
  net: [],
  http: ["events"],
  scope: ["db"],
  setting: ["db", "http"],
  auth: ["db", "http"],
  "plugin-host": ["hmr", "http", "net", "setting"],
  peer: ["scope", "http"],
  bootstrap: ["hmr"],
  terminal: ["http", "auth", "setting"],
  sandbox: ["plugin-host", "setting"],
  workspace: ["http", "scope"],
  trace: ["db", "scope", "http"],
  observability: ["db", "http", "scope"],
  model: ["db", "http", "net"],
  session: ["scope", "db", "events", "trace", "workspace", "peer"],
  "agent-api": ["scope", "db", "session"],
  agent: ["scope", "auth", "session", "agent-api", "trace", "workspace"],
  project: ["scope", "db", "setting", "model", "session", "agent", "peer"],
  workbench: ["scope", "events", "session", "agent", "trace"],
  messaging: ["db", "http", "setting", "session", "observability"],
  organization: ["scope", "agent", "session", "project", "messaging"],
  plugin: ["plugin-host", "http", "db", "setting", "peer", "workbench"],
  platform: ["plugin-host", "session", "agent", "project", "peer", "plugin"],
};

export const PACKAGE_ROLE: Readonly<Record<string, string>> = {
  hmr: "non-hot-reloadable HMR host, HotResources, /api/v1/sys/*",
  db: "SQLite handle & DbModule.migrations slot",
  events: "stateless real-time EventHub",
  net: "outbound proxy (http/https/socks5) & reachability probe",
  http: "inbound HTTP surface, LocalEndpoint & 5 horizontal slots",
  scope: "DataRoot, ServerIdentity, Scope VFS & lifecycle cascade",
  setting: "server KV settings & user UI preferences",
  auth: "sessions, users, middleware & FirstAdmin slot",
  "plugin-host": "DI plugin loader, config, packages & Reassembly",
  peer: "single-authority Hub data plane (PeerDirectory, proxy, relay)",
  bootstrap: "bare-host/container /api/v1/sys/* PQ TLS 1.3 control plane",
  terminal: "PTY & remote terminal streams",
  sandbox: "execution sandbox policy & backends",
  workspace: "filesystem & workspace isolation",
  trace: "append-only trace storage & history index",
  observability: "usage & error telemetry",
  model: "model catalog, provider auth & routing",
  session: "active session runtime & SessionFeed",
  "agent-api": "external Agent API surface",
  agent: "agent configuration, skills & tasks",
  project: "project membership, settings & model sync",
  workbench: "self-evolution & app workbenches",
  messaging: "external chat connectors & bindings",
  organization: "company mode & multi-agent collaboration",
  plugin: "plugin marketplace, CLI commands & web compile",
  platform: "full server runtime assembly",
  kernel: "shared DI, @Module, @Interface & Slot<D,C> framework (not L0)",
};

export function pkgNameOfId(id: string): string {
  return id === "hmr" ? "@prismshadow/penguin-hmr" : `@prismshadow/penguin-library-${id}`;
}

export function pkgRelDirOfId(id: string): string {
  return id === "hmr" ? `packages/${id}` : `library/${id}`;
}

export function layerOfPkgId(id: string): ArchLayerId {
  for (const g of ARCH_LAYER_GROUPS) {
    if (g.packages.includes(id)) return g.id;
  }
  return "L1";
}

export function theoryUsedByMap(): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const id of ARCH_PACKAGE_IDS) out[id] = [];
  for (const [from, deps] of Object.entries(THEORY_DEPS)) {
    for (const dep of deps) out[dep]?.push(from);
  }
  return out;
}
