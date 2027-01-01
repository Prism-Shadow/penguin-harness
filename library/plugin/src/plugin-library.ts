/**
 * Library lookups shared by every surface that installs from the built-in plugin library —
 * the plugins route's install and Agent creation's seed list — plus the projections from
 * library and installed shapes onto the wire types. Names are resolved as a whole batch
 * before a single file is written, so an unknown name leaves nothing half-installed.
 *
 * The projections are allowlists rather than strip-these spreads, so a field added to the
 * library types is withheld from the API until someone adds it here on purpose; skill bodies
 * and hook scripts never travel in a listing, and neither does an icon's image: a listing names
 * the route that serves it (http/icon-response.ts).
 */
import { needsSignIn } from "@prismshadow/penguin-core";
import type {
  HookManifest,
  IconImage,
  InstalledMcpServer,
  LibraryPlugin,
  PluginMcpServer,
  SkillMetadata,
} from "@prismshadow/penguin-core";
import type {
  AgentMcpServerItem,
  HookItem,
  McpTransport,
  PluginItem,
  PluginMcpServerItem,
  SkillMetadataItem,
} from "./types.js";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import { iconRef } from "@prismshadow/penguin-library-http/icon-response";
import type { PluginLibrary } from "./library-module.js";

/**
 * The library plugin `ref` names: by its plugin name (`notes`), or by the npm package name it was
 * installed as (`@acme/notes`), which is what `penguin plugin list` and the Plugins page's package
 * line show. Undefined when the library carries neither.
 */
export function findLibraryPlugin(
  library: Pick<PluginLibrary, "get" | "list">,
  ref: string,
): LibraryPlugin | undefined {
  return library.get(ref) ?? library.list().find((p) => p.packageName === ref);
}

/**
 * Resolves library plugin names — or the npm package names they were installed as — to their
 * entries, in the order given. Throws 404 `unknown_plugin` on the first that the library does not
 * carry — the caller is expected to run this before it creates or writes anything.
 */
export function resolveLibraryPlugins(
  library: Pick<PluginLibrary, "get" | "list">,
  names: readonly string[],
): LibraryPlugin[] {
  return names.map((name) => {
    const plugin = findLibraryPlugin(library, name);
    if (!plugin) {
      throw new HttpError(404, "unknown_plugin", `Plugin is not in the library: ${name}`);
    }
    return plugin;
  });
}

/**
 * The plugins a new Agent is seeded with: the picked names in pick order, then each
 * default-install plugin the caller asked for (see `AgentCreation.defaultPlugins` — a
 * caller that sends nothing gets none).
 */
export function seedPluginNames(
  picked: readonly string[],
  defaults: readonly Pick<LibraryPlugin, "name">[],
): string[] {
  const names = [...picked];
  for (const { name } of defaults) if (!names.includes(name)) names.push(name);
  return names;
}

const segment = encodeURIComponent;

/** Where a library plugin's icon is served (any signed-in user, like the listing). */
export const libraryIconRoute = (plugin: string): string => `/api/plugins/${segment(plugin)}/icon`;

/** Where a library plugin's full-colour icon is served (any signed-in user, like the listing). */
export const libraryColorIconRoute = (plugin: string): string =>
  `/api/plugins/${segment(plugin)}/color-icon`;

/** Where an installed Skill's icon is served (Project members). */
export const agentSkillIconRoute = (projectId: string, agentId: string, name: string): string =>
  `/api/projects/${segment(projectId)}/agents/${segment(agentId)}/skills/${segment(name)}/icon`;

/** Where an installed hook package's icon is served (Project members). */
export const agentHookIconRoute = (projectId: string, agentId: string, name: string): string =>
  `/api/projects/${segment(projectId)}/agents/${segment(agentId)}/hooks/${segment(name)}/icon`;

/**
 * A skill as the API describes it — the library side, the installed side and the directory side
 * all carry these fields. Its icon travels, by URL, when the caller names the route serving it:
 * installed and directory lists do, the library listing does not (see toPluginItem).
 */
export function toSkillItem(
  skill: SkillMetadata & { icon?: IconImage },
  iconRoute?: string,
): SkillMetadataItem {
  return {
    name: skill.name,
    description: skill.description,
    ...(skill.shortDescription !== undefined ? { shortDescription: skill.shortDescription } : {}),
    ...(skill.shortDescriptionZh !== undefined
      ? { shortDescriptionZh: skill.shortDescriptionZh }
      : {}),
    ...(skill.icon !== undefined && iconRoute !== undefined
      ? { icon: iconRef(iconRoute, skill.icon) }
      : {}),
    version: skill.version,
    ...(skill.pluginVersion !== undefined ? { pluginVersion: skill.pluginVersion } : {}),
  };
}

/** The hook points a manifest answers at, in a fixed order. */
export function hookEvents(manifest: HookManifest): string[] {
  return [
    ...(manifest.user_prompt.length > 0 ? ["user_prompt"] : []),
    ...(manifest.pre_tool_use.length > 0 ? ["pre_tool_use"] : []),
    ...(manifest.stop.length > 0 ? ["stop"] : []),
  ];
}

/** An installed hook package as the API describes it: the manifest without its scripts, plus the icon installed beside it, by the URL `iconRoute` serves it at. */
export function toHookItem(hook: HookManifest & { icon?: IconImage }, iconRoute: string): HookItem {
  return {
    name: hook.name,
    description: hook.description,
    ...(hook.description_zh !== undefined ? { descriptionZh: hook.description_zh } : {}),
    version: hook.version,
    ...(hook.plugin_version !== undefined ? { pluginVersion: hook.plugin_version } : {}),
    events: hookEvents(hook),
    ...(hook.icon !== undefined ? { icon: iconRef(iconRoute, hook.icon) } : {}),
  };
}

/** An MCP entry's transport: the one it names, else `stdio` for a command and `http` for a URL (core's inference). */
export function mcpTransport(config: Record<string, unknown>): McpTransport {
  const named = config["transport"];
  if (named === "stdio" || named === "http" || named === "sse") return named;
  return typeof config["command"] === "string" ? "stdio" : "http";
}

/** What an MCP entry connects to, for display: the URL (http/sse), or the command and its arguments (stdio). Never a header or an env value. */
export function mcpTarget(config: Record<string, unknown>): string {
  if (mcpTransport(config) !== "stdio")
    return typeof config["url"] === "string" ? config["url"] : "";
  const args = Array.isArray(config["args"])
    ? config["args"].filter((arg): arg is string => typeof arg === "string")
    : [];
  return [typeof config["command"] === "string" ? config["command"] : "", ...args].join(" ");
}

/** A plugin's MCP server as the library lists it (no config value travels). */
export function toPluginMcpServerItem(server: PluginMcpServer): PluginMcpServerItem {
  return {
    name: server.name,
    transport: mcpTransport(server.config),
    target: mcpTarget(server.config),
    setup: server.setup.map((item) => ({
      key: item.key,
      ...(item.label !== undefined ? { label: item.label } : {}),
      ...(item.labelZh !== undefined ? { labelZh: item.labelZh } : {}),
      ...(item.help !== undefined ? { help: item.help } : {}),
    })),
    oauth: server.oauth,
    signIn: needsSignIn(server.config),
  };
}

/** One of an Agent's MCP servers as the API describes it (no config value travels). */
export function toAgentMcpServerItem(server: InstalledMcpServer): AgentMcpServerItem {
  const { entry } = server;
  return {
    name: entry.name,
    transport: mcpTransport(entry.config),
    target: mcpTarget(entry.config),
    ...(entry.plugin !== undefined ? { plugin: entry.plugin } : {}),
    ...(entry.pluginVersion !== undefined ? { pluginVersion: entry.pluginVersion } : {}),
    missingKeys: server.missingKeys,
    signIn: server.signIn,
  };
}

/**
 * Everything a plugin ships as files the detail view can open, keyed by path relative to the
 * plugin directory: each skill's installable SKILL.md (frontmatter stamped, what an install
 * writes) and its auxiliary files under `skills/<name>/`, then the hook package's scripts
 * under `hooks/`.
 */
export function pluginFiles(plugin: LibraryPlugin): Record<string, string> {
  const files: Record<string, string> = {};
  for (const skill of plugin.skills) {
    files[`skills/${skill.name}/SKILL.md`] = skill.content;
    for (const [rel, text] of Object.entries(skill.files ?? {})) {
      files[`skills/${skill.name}/${rel}`] = text;
    }
  }
  for (const [rel, text] of Object.entries(plugin.hooks?.files ?? {})) {
    files[`hooks/${rel}`] = text;
  }
  for (const workbench of plugin.workbenches ?? []) {
    for (const [rel, text] of Object.entries(workbench.files))
      files[`workbenches/${workbench.name}/${rel}`] = text;
  }
  return files;
}

/**
 * A library plugin as the listing describes it: its manifest's display fields (each only when the
 * package carries it), its npm version, and each part's dated version (every skill's, the hook
 * package's) for the update dialog to name what changes. Its skills go without their icon: it is
 * the plugin's, named once on the plugin itself.
 */
export function toPluginItem(plugin: LibraryPlugin): PluginItem {
  return {
    name: plugin.name,
    ...(plugin.title !== undefined ? { title: plugin.title } : {}),
    ...(plugin.titleZh !== undefined ? { titleZh: plugin.titleZh } : {}),
    description: plugin.description,
    ...(plugin.descriptionZh !== undefined ? { descriptionZh: plugin.descriptionZh } : {}),
    ...(plugin.shortDescription !== undefined ? { shortDescription: plugin.shortDescription } : {}),
    ...(plugin.shortDescriptionZh !== undefined
      ? { shortDescriptionZh: plugin.shortDescriptionZh }
      : {}),
    version: plugin.version,
    package: plugin.packageName,
    source: plugin.source ?? "builtin",
    ...(plugin.author !== undefined ? { author: plugin.author } : {}),
    ...(plugin.license !== undefined ? { license: plugin.license } : {}),
    ...(plugin.homepage !== undefined ? { homepage: plugin.homepage } : {}),
    ...(plugin.repository !== undefined ? { repository: plugin.repository } : {}),
    ...(plugin.compatible !== undefined ? { compatible: plugin.compatible } : {}),
    skills: plugin.skills.map((skill) => toSkillItem(skill)),
    ...(plugin.workbenches
      ? { workbenches: plugin.workbenches.map(({ name, version }) => ({ name, version })) }
      : {}),
    hooks: plugin.hooks ? hookEvents(plugin.hooks.manifest) : [],
    ...(plugin.hooks !== undefined ? { hookVersion: plugin.hooks.manifest.version } : {}),
    ...(plugin.icon !== undefined
      ? { icon: iconRef(libraryIconRoute(plugin.name), plugin.icon) }
      : {}),
    ...(plugin.colorIcon !== undefined
      ? { colorIcon: iconRef(libraryColorIconRoute(plugin.name), plugin.colorIcon) }
      : {}),
    ...(plugin.quickStart !== undefined ? { quickStart: plugin.quickStart } : {}),
    ...(plugin.onboarding !== undefined ? { onboarding: plugin.onboarding } : {}),
    ...(plugin.composerMode ? { composerMode: true as const } : {}),
    ...(plugin.composerTitle !== undefined ? { composerTitle: plugin.composerTitle } : {}),
    ...(plugin.composerTitleZh !== undefined ? { composerTitleZh: plugin.composerTitleZh } : {}),
    ...(plugin.composerDescription !== undefined
      ? { composerDescription: plugin.composerDescription }
      : {}),
    ...(plugin.composerDescriptionZh !== undefined
      ? { composerDescriptionZh: plugin.composerDescriptionZh }
      : {}),
    ...(plugin.composerNotice !== undefined ? { composerNotice: plugin.composerNotice } : {}),
    ...(plugin.composerNoticeZh !== undefined ? { composerNoticeZh: plugin.composerNoticeZh } : {}),
    ...(plugin.composerCommand ? { composerCommand: plugin.composerCommand } : {}),
    ...(plugin.defaultInstall ? { defaultInstall: true as const } : {}),
    mcpServers: plugin.mcpServers.map(toPluginMcpServerItem),
    modules: plugin.modules,
  };
}
