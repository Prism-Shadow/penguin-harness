/**
 * A plugin's status, and the facts of each Agent it is read from. A plugin of Skills, hooks and MCP
 * servers is on Agents: installed when one carries every part, or when the server lists its copy as
 * behind. A server waiting for a key is installed all the same. A server module is on the server:
 * installed, waiting for a restart, failed, or only elsewhere. One that is both follows its module,
 * and says when a request waits (`awaiting`) or was declined (`stopped`).
 */
import type { AgentSummary } from "@prismshadow/penguin-server/api";
import type {
  AgentMcpServerItem,
  PluginItem,
  PluginMcpServerItem,
  PluginModuleStatus,
  QuickStartItem,
} from "@prismshadow/penguin-library-plugin/types";
import { S } from "@prismshadow/penguin-web/internal";

/** By name: the Skills and hook packages with their version, and the MCP servers. */
export interface AgentInstalls {
  skills: ReadonlyMap<string, string>;
  workbenches?: ReadonlyMap<string, { plugin: string; version: string }>;
  hooks: ReadonlyMap<string, string>;
  mcp: ReadonlyMap<string, AgentMcpServerItem>;
}

/** agentId → what is installed there; the page's snapshot, rewritten in place by optimistic updates. */
export type InstalledMap = ReadonlyMap<string, AgentInstalls>;

/** The fields of a plugin the install questions read (the page passes the whole item; tests can pass just these). */
export type PluginParts = Pick<
  PluginItem,
  "name" | "skills" | "hooks" | "mcpServers" | "workbenches"
>;

export type PluginStatus =
  | "update"
  | "installed"
  | "awaiting"
  | "restart"
  | "failed"
  | "incompatible"
  | "stopped"
  | "not-here"
  | "available";

/**
 * `pending` waits for a restart, FAILED would not change with one, `disabled` can't run here,
 * `unsynced` is not reported by its machine yet, `none` is not listed.
 */
export type ModuleState = "none" | "pending" | "active" | "failed" | "disabled" | "unsynced";

/** The Agent's entry of one of the plugin's MCP servers: one by that name the plugin installed — a server the user added under the same name is not the plugin's. */
function pluginServer(
  plugin: Pick<PluginItem, "name">,
  installs: AgentInstalls,
  server: string,
): AgentMcpServerItem | undefined {
  const entry = installs.mcp.get(server);
  return entry?.plugin === plugin.name ? entry : undefined;
}

/** Whether an Agent carries any part of the plugin: one of its skills, its hook package (named after the plugin), or one of its MCP servers. */
export function pluginPresent(plugin: PluginParts, installs: AgentInstalls | undefined): boolean {
  if (installs === undefined) return false;
  return (
    (plugin.workbenches ?? []).some(
      (w) => installs.workbenches?.get(w.name)?.plugin === plugin.name,
    ) ||
    plugin.skills.some((skill) => installs.skills.has(skill.name)) ||
    (plugin.hooks.length > 0 && installs.hooks.has(plugin.name)) ||
    plugin.mcpServers.some((server) => pluginServer(plugin, installs, server.name) !== undefined)
  );
}

/**
 * Whether a library plugin can go on an Agent at all: it ships a Skill, a hook package, an MCP
 * server or a workbench. A package of server modules alone ships nothing an Agent carries.
 */
export function agentInstallable(plugin: PluginParts): boolean {
  return (
    (plugin.workbenches?.length ?? 0) +
      plugin.skills.length +
      (plugin.hooks.length > 0 ? 1 : 0) +
      plugin.mcpServers.length >
    0
  );
}

/** Whether an Agent carries every Skill, hook package, MCP server and workbench in the plugin. A plugin that ships nothing is on no Agent. */
export function pluginComplete(plugin: PluginParts, installs: AgentInstalls | undefined): boolean {
  if (installs === undefined) return false;
  return (
    agentInstallable(plugin) &&
    (plugin.workbenches ?? []).every(
      (w) => installs.workbenches?.get(w.name)?.plugin === plugin.name,
    ) &&
    plugin.skills.every((skill) => installs.skills.has(skill.name)) &&
    (plugin.hooks.length === 0 || installs.hooks.has(plugin.name)) &&
    plugin.mcpServers.every((server) => pluginServer(plugin, installs, server.name) !== undefined)
  );
}

/** The keys they miss, once each, and whether one needs a sign-in; null without any. */
export function pluginMcpState(
  plugin: PluginParts,
  installs: AgentInstalls | undefined,
): { missingKeys: string[]; signIn: boolean } | null {
  if (installs === undefined) return null;
  const carried = plugin.mcpServers
    .map((server) => pluginServer(plugin, installs, server.name))
    .filter((entry): entry is AgentMcpServerItem => entry !== undefined);
  if (carried.length === 0) return null;
  return {
    missingKeys: [...new Set(carried.flatMap((entry) => entry.missingKeys))],
    signIn: carried.some((entry) => entry.signIn),
  };
}

/** The plugin's stdio servers: commands this server runs whenever a session of an Agent that has them starts. */
export function stdioServers(plugin: Pick<PluginItem, "mcpServers">): PluginMcpServerItem[] {
  return plugin.mcpServers.filter((server) => server.transport === "stdio");
}

/** It brings a stdio server the Agent doesn't have: whoever installs has seen the command once. */
export function installNeedsConfirm(
  plugin: PluginParts,
  installs: AgentInstalls | undefined,
): boolean {
  return stdioServers(plugin).some(
    (server) => installs === undefined || pluginServer(plugin, installs, server.name) === undefined,
  );
}

/** Which Agents of the Project use a plugin, and which of those the server lists as behind on it. */
export interface LibraryUsage {
  /** Agents that have the plugin: every part, or a copy listed as behind. */
  usedBy: string[];
  /** Agents the server lists as behind on it that still carry some of it. */
  behind: string[];
  /** Of `usedBy`, the Agents counted as last seen: on a machine that cannot be asked right now. */
  lastSeen?: string[];
}

/** An Agent as the usage reads it; `lastSeen` marks one on a machine out of reach right now. */
export type UsageAgent = Pick<AgentSummary, "agentId" | "pluginUpdates"> & { lastSeen?: boolean };

/**
 * Only Agents that were read count, and one is behind only while it still shows a part: the lists
 * are read again after a write, but the page moves first. An Agent out of reach counts as last seen
 * (`lastSeen`).
 */
export function libraryUsage(
  plugin: PluginParts,
  agents: ReadonlyArray<UsageAgent>,
  installed: InstalledMap,
): LibraryUsage {
  const targets = [...new Map(agents.map((agent) => [agent.agentId, agent])).values()];
  const behind = targets
    .filter(
      (agent) =>
        agent.pluginUpdates.some((update) => update.name === plugin.name) &&
        pluginPresent(plugin, installed.get(agent.agentId)),
    )
    .map((agent) => agent.agentId);
  const using = targets.filter(
    (agent) =>
      behind.includes(agent.agentId) || pluginComplete(plugin, installed.get(agent.agentId)),
  );
  return {
    usedBy: using.map((agent) => agent.agentId),
    behind,
    lastSeen: using.filter((agent) => agent.lastSeen === true).map((agent) => agent.agentId),
  };
}

/** A server module's status, from its state on the machine in view. */
export function moduleStatus(state: ModuleState): PluginStatus {
  switch (state) {
    case "active":
      return "installed";
    case "pending":
      return "restart";
    case "failed":
      return "failed";
    case "disabled":
      return "incompatible";
    case "unsynced":
      return "not-here";
    case "none":
      return "available";
  }
}

/** Null while the module runs: then that is its status. */
export function moduleRequestStatus(
  mod: Pick<PluginModuleStatus, "state" | "request"> | undefined,
): "awaiting" | "stopped" | null {
  if (mod?.state !== "off" || mod.request === undefined) return null;
  return mod.request.status === "pending" ? "awaiting" : "stopped";
}

/**
 * A plugin's status: what stands of an ask for its server module where there is one
 * (`moduleRequestStatus`), else the module's where it is one, its Agents' otherwise.
 */
export function pluginStatus(
  row: { module?: { state: ModuleState } },
  usage: LibraryUsage | null,
  mod?: Pick<PluginModuleStatus, "state" | "request">,
): PluginStatus {
  const asked = moduleRequestStatus(mod);
  if (asked !== null) return asked;
  if (row.module !== undefined) return moduleStatus(row.module.state);
  if (usage === null) return "available";
  if (usage.behind.length > 0) return "update";
  return usage.usedBy.length > 0 ? "installed" : "available";
}

/**
 * Every part whose version differs, older or edited, and every MCP server, which is replaced whole
 * and has no version. What the Agent lacks is not listed: there is no old one to show.
 */
export function changedParts(
  plugin: PluginParts & Pick<PluginItem, "hookVersion">,
  installs: AgentInstalls | undefined,
): ChangedPart[] {
  if (installs === undefined) return [];
  const parts: ChangedPart[] = [];
  for (const skill of plugin.skills) {
    const installed = installs.skills.get(skill.name);
    if (installed !== undefined && installed !== skill.version) {
      parts.push({ kind: "skill", name: skill.name, installed, library: skill.version });
    }
  }
  for (const w of plugin.workbenches ?? []) {
    const installed = installs.workbenches?.get(w.name);
    if (installed?.plugin === plugin.name && installed.version !== w.version)
      parts.push({
        kind: "workbench",
        name: w.name,
        installed: installed.version,
        library: w.version,
      });
  }
  const hooks = installs.hooks.get(plugin.name);
  if (plugin.hookVersion !== undefined && hooks !== undefined && hooks !== plugin.hookVersion) {
    parts.push({ kind: "hooks", name: plugin.name, installed: hooks, library: plugin.hookVersion });
  }
  for (const server of plugin.mcpServers) {
    if (pluginServer(plugin, installs, server.name) !== undefined) {
      parts.push({ kind: "mcp", name: server.name, installed: "", library: "" });
    }
  }
  return parts;
}

/** One part an update rewrites. MCP servers have no versions and are replaced whole. */
export interface ChangedPart {
  kind: "skill" | "hooks" | "mcp" | "workbench";
  name: string;
  installed: string;
  library: string;
}

/** While the server module does not run on the Agent's server. */
export type AgentModuleMarkKind = "off" | "awaiting" | "stopped" | "failed" | "restart";

/**
 * What the viewer can do about it: enable the module, ask the administrator to, or nothing.
 */
export type AgentModuleAction = "enable" | "request" | null;

export interface AgentModuleMark {
  kind: AgentModuleMarkKind;
  action: AgentModuleAction;
  /** Why, for `failed`. */
  reason?: string;
}

/** Who looks at the mark, and where the Agent lives. */
export interface ModuleViewer {
  /** The server's administrator. */
  isAdmin: boolean;
  /** The Agent lives on a machine, whose plugin list this server keeps. */
  onMachine: boolean;
}

/**
 * The mark of the server module and what can be done about it; null while it runs. On this server
 * it can be enabled by an administrator, or by anyone when it is built in, and else asked for; what
 * an administrator declined is theirs to answer. On a machine only a module that its build ships
 * can be listed from here. One that failed or waits for a restart is listed already.
 */
export function agentModuleMark(
  mod: PluginModuleStatus | undefined,
  viewer: ModuleViewer,
): AgentModuleMark | null {
  if (mod === undefined || mod.state === "running") return null;
  if (mod.state === "failed" || mod.state === "unsatisfied") {
    return { kind: "failed", action: null, reason: mod.reason ?? "" };
  }
  if (mod.state === "restart") return { kind: "restart", action: null };
  const kind: AgentModuleMarkKind =
    mod.request?.status === "pending"
      ? "awaiting"
      : mod.request?.status === "declined"
        ? "stopped"
        : "off";
  if (viewer.onMachine) return { kind, action: mod.builtin ? "enable" : null };
  if (kind !== "off") return { kind, action: viewer.isAdmin ? "enable" : null };
  return { kind, action: mod.builtin || viewer.isAdmin ? "enable" : "request" };
}

/** What its package declares, else its first Skill by name; null without either. */
export function libraryQuickStart(
  plugin: Pick<PluginItem, "skills" | "quickStart">,
): QuickStartItem | null {
  if (plugin.quickStart !== undefined) return plugin.quickStart;
  const skill = plugin.skills[0];
  return skill === undefined
    ? null
    : { prompt: S.skills.quickInvokeText(skill.name), skills: [skill.name] };
}

/**
 * A library plugin's onboarding workbench: only the one explicitly declared by its card's
 * `onboarding` field (and present in its shipped workbenches); null when undeclared.
 */
export function onboardingWorkbench(
  plugin: Pick<PluginItem, "workbenches" | "onboarding">,
): string | null {
  if (plugin.onboarding === undefined) return null;
  return (plugin.workbenches ?? []).some((w) => w.name === plugin.onboarding)
    ? plugin.onboarding
    : null;
}
