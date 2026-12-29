/**
 * An Agent's plugins, and which plugin each of its parts came from. That is read from what is on
 * disk: a Skill by its name, an MCP server by its `plugin` field, a workbench by its install
 * receipt, a hook package by its directory's name where the library or another part knows it. What
 * nothing claims is the person's own.
 * The server says which copies are behind or ahead of the library; the page compares no versions.
 */
import type { PluginUpdateRef } from "@prismshadow/penguin-library-agent/types";
import type {
  AgentMcpServerItem,
  AgentPluginsInstallResponse,
  HookItem,
  PluginGroupItem,
  PluginItem,
  SkillMetadataItem,
} from "@prismshadow/penguin-library-plugin/types";
import type { WorkbenchInfo } from "@prismshadow/penguin-library-workbench";
import { installsOf } from "./agent-installs";
import { agentInstallable, pluginComplete, type AgentInstalls } from "./plugin-status";

/**
 * What a plugin is to the Agent: whole, behind the library, newer than the library, partial, gone
 * from it — or not on the Agent at all, and installable.
 */
export type AgentPluginStatus =
  "installed" | "update" | "ahead" | "incomplete" | "not-in-library" | "available";

/** Parts of one kind or another on the Agent. */
export interface AgentParts {
  skills: SkillMetadataItem[];
  hooks: HookItem[];
  mcpServers: AgentMcpServerItem[];
  workbenches: WorkbenchInfo[];
}

/** What a library plugin ships and the Agent lacks, by name. */
export interface MissingParts {
  skills: string[];
  /** The plugin ships hooks and the Agent has no hook package of its name. */
  hooks: boolean;
  mcpServers: string[];
  workbenches: string[];
}

/** One plugin, as the Agent carries it (or could). */
export interface AgentPluginGroup {
  name: string;
  /** The library's entry; null once an admin removed the plugin from the library. */
  plugin: PluginItem | null;
  /** The library category the plugin is listed under; null once it left the library. */
  category: string | null;
  /** What the Agent carries of it; empty for an available plugin. */
  parts: AgentParts;
  /** What the library ships and the Agent lacks; all empty unless the plugin is incomplete. */
  missing: MissingParts;
  status: AgentPluginStatus;
  /** What reinstalling brings, for a copy behind or ahead; else null. */
  libraryVersion: string | null;
  /** As its parts recorded it at install; null when none did or they disagree. */
  installedVersion: string | null;
}

export interface AgentPluginGroups {
  /** Plugins the Agent carries a part of, by name. */
  groups: AgentPluginGroup[];
  /** Library plugins the Agent carries nothing of and could install, by name; status "available". */
  available: AgentPluginGroup[];
  /** What belongs to no plugin. */
  own: AgentParts;
}

const noParts = (): AgentParts => ({ skills: [], hooks: [], mcpServers: [], workbenches: [] });
const nothingMissing = (): MissingParts => ({
  skills: [],
  hooks: false,
  mcpServers: [],
  workbenches: [],
});

/** Whether a group of parts holds anything at all. */
export function hasParts(parts: AgentParts): boolean {
  return (
    parts.skills.length + parts.hooks.length + parts.mcpServers.length + parts.workbenches.length >
    0
  );
}

/** What of the library plugin the Agent does not carry, by the rules `pluginComplete` reads. */
function missingParts(plugin: PluginItem, installs: AgentInstalls): MissingParts {
  return {
    skills: plugin.skills.map((s) => s.name).filter((name) => !installs.skills.has(name)),
    hooks: plugin.hooks.length > 0 && !installs.hooks.has(plugin.name),
    mcpServers: plugin.mcpServers
      .map((m) => m.name)
      .filter((name) => installs.mcp.get(name)?.plugin !== plugin.name),
    workbenches: (plugin.workbenches ?? [])
      .map((w) => w.name)
      .filter((name) => installs.workbenches?.get(name)?.plugin !== plugin.name),
  };
}

/** The one value all parts that carry one agree on. */
function recordedVersion(parts: AgentParts, receipts: ReadonlyMap<string, string>): string | null {
  const versions = new Set(
    [
      ...parts.skills.map((s) => s.pluginVersion),
      ...parts.hooks.map((h) => h.pluginVersion),
      ...parts.mcpServers.map((m) => m.pluginVersion),
      ...parts.workbenches.map((w) => receipts.get(w.id)),
    ].filter((v): v is string => v !== undefined && v !== ""),
  );
  return versions.size === 1 ? [...versions][0]! : null;
}

/** Name order, as the Plugins page sorts its cards. */
const byName = (a: AgentPluginGroup, b: AgentPluginGroup) =>
  a.name < b.name ? -1 : a.name > b.name ? 1 : 0;

/** `updates` and `ahead` are what the Agent's server lists it as behind on and ahead of. */
export function agentPluginGroups(
  library: readonly PluginGroupItem[],
  installed: AgentPluginsInstallResponse,
  workbenches: readonly WorkbenchInfo[],
  updates: readonly PluginUpdateRef[],
  ahead: readonly PluginUpdateRef[] = [],
): AgentPluginGroups {
  /** Each plugin once, under the first category that lists it. */
  const entries = new Map<string, { plugin: PluginItem; category: string }>();
  for (const group of library) {
    for (const plugin of group.plugins) {
      if (!entries.has(plugin.name)) entries.set(plugin.name, { plugin, category: group.id });
    }
  }
  /** The first library plugin to contribute each Skill name. */
  const skillOwner = new Map<string, string>();
  for (const { plugin } of entries.values()) {
    for (const skill of plugin.skills) {
      if (!skillOwner.has(skill.name)) skillOwner.set(skill.name, plugin.name);
    }
  }
  const receipts = new Map((installed.workbenches ?? []).map((w) => [w.name, w.plugin]));
  const receiptVersions = new Map<string, string>();
  for (const w of installed.workbenches ?? []) {
    if (w.pluginVersion !== undefined) receiptVersions.set(w.name, w.pluginVersion);
  }

  const parts = new Map<string, AgentParts>();
  const own = noParts();
  const into = (owner: string | undefined): AgentParts => {
    if (owner === undefined) return own;
    let group = parts.get(owner);
    if (group === undefined) {
      group = noParts();
      parts.set(owner, group);
    }
    return group;
  };

  for (const skill of installed.skills) into(skillOwner.get(skill.name)).skills.push(skill);
  for (const server of installed.mcpServers) {
    // The user's own servers are the Tools tab's alone.
    if (server.plugin !== undefined) into(server.plugin).mcpServers.push(server);
  }
  for (const workbench of workbenches) into(receipts.get(workbench.id)).workbenches.push(workbench);
  // Last: a hook package joins a plugin the records above already named.
  for (const hook of installed.hooks) {
    const known = entries.has(hook.name) || parts.has(hook.name);
    into(known ? hook.name : undefined).hooks.push(hook);
  }

  const behind = new Map(updates.map((u) => [u.name, u.version]));
  const newer = new Map(ahead.map((u) => [u.name, u.version]));
  const installs = installsOf(installed);
  const carried = (name: string): AgentPluginGroup => {
    const entry = entries.get(name);
    const carriedParts = parts.get(name)!;
    const group = {
      name,
      parts: carriedParts,
      missing: nothingMissing(),
      libraryVersion: null,
      installedVersion: recordedVersion(carriedParts, receiptVersions),
    };
    if (entry === undefined) {
      return { ...group, plugin: null, category: null, status: "not-in-library" };
    }
    const { plugin, category } = entry;
    const behindAt = behind.get(name);
    if (behindAt !== undefined) {
      return {
        ...group,
        plugin,
        category,
        status: "update",
        libraryVersion: plugin.version || behindAt,
      };
    }
    const aheadOf = newer.get(name);
    if (aheadOf !== undefined) {
      return {
        ...group,
        plugin,
        category,
        status: "ahead",
        libraryVersion: plugin.version || aheadOf,
      };
    }
    if (pluginComplete(plugin, installs))
      return { ...group, plugin, category, status: "installed" };
    return {
      ...group,
      plugin,
      category,
      missing: missingParts(plugin, installs),
      status: "incomplete",
    };
  };
  const available = [...entries.values()]
    .filter(({ plugin }) => !parts.has(plugin.name) && agentInstallable(plugin))
    .map(({ plugin, category }): AgentPluginGroup => ({
      name: plugin.name,
      plugin,
      category,
      parts: noParts(),
      missing: nothingMissing(),
      status: "available",
      libraryVersion: null,
      installedVersion: null,
    }));
  return {
    groups: [...parts.keys()].map(carried).sort(byName),
    available: available.sort(byName),
    own,
  };
}
