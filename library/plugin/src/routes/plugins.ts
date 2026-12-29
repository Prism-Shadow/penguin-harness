/**
 * Plugins: the library this build ships, the registry a deployment lists, and what an
 * Agent has installed.
 *   GET    /api/plugins                                   # the built-in library by category (any logged-in user)
 *   GET    /api/plugins/:plugin/files                     # the files a library plugin ships, for the detail view's browser
 *   GET    /api/plugins/:plugin/readme                    # a library plugin's README.md, from its package root (404 without one)
 *   GET    /api/plugins/:plugin/archive                   # a library plugin's package as a zip, for another server to import
 *   GET    /api/plugins/:plugin/icon                      # a library plugin's icon, as an image (http/icon-response.ts)
 *   GET    /api/plugins/:plugin/color-icon                # a library plugin's full-colour icon (its card's colorIcon), as an image
 *   GET    /api/plugins/registry                          # the merged plugin index: the builtin entries, the published ones, the server modules an admin installed from a link or a zip, and those the build ships that nothing else lists
 *   GET    /api/plugins/registry/color-icon?name=…        # a verified app preview, requested separately
 *   GET    /api/plugins/registry/icon?name=…              # one listed entry's icon, as an image
 *   GET    /api/plugins/registry/readme?name=…            # one listed entry's long-form readme
 *   GET    /api/plugins/registry/archive?name=…           # one listed package on this server, as a zip
 *   GET    /api/projects/:p/agents/:a/plugins             # the Agent's installed parts, and how the library's server modules stand here (any member)
 *   POST   /api/projects/:p/agents/:a/plugins             # install plugins from the library, their server modules with them (any member)
 *   DELETE /api/projects/:p/agents/:a/plugins/:name       # uninstall all of one plugin (owner only)
 *   GET    /api/projects/:p/agents/:a/mcp-servers         # the Agent's MCP servers: target, provenance, what keeps each from connecting (any member)
 *   DELETE /api/projects/:p/agents/:a/mcp-servers/:name   # remove one MCP server entry, whoever added it (any member)
 * A plugin that also ships server modules brings them along (PRFC-0031, services/plugin-modules.ts):
 * after the Agent part is written, its modules are listed in this server's own table, or asked of
 * the administrator — unless `skipModules`, which the Web App sends to a machine whose plugin list
 * the hub owns. That step can re-assemble the App, so it is the install's last; what answers after
 * it only reads files and the module statuses, which survive the swap.
 *
 * Installing a plugin writes each of its skills to agent_state/skills/<name>/, its hook
 * package to agent_state/hooks/<plugin>/ (hooks.json + scripts) and its MCP servers into the
 * Agent's `tools.mcpServers` (each entry carrying the plugin's name); reinstalling overwrites
 * with library content (i.e. an update). A server name the Agent already has from someone else
 * refuses the whole request before anything is written (409 `mcp_server_name_taken`).
 * Installed skills and hook packages keep their own routes (skills.ts, hooks.ts); MCP servers
 * are listed and removed here, one by one — anyone who can edit the Agent's config could
 * already rewrite the whole list. Uninstalling a whole plugin is one request that removes
 * every part on the server (services/plugin-uninstall.ts), so a failure half-way is reported
 * rather than leaving a page to guess which of its own requests landed.
 *
 * Library and registry are two views of one kind of thing — a package of skills and/or
 * hooks. The library is what this build carries; the registry is what the deployment can
 * fetch. Both are deployment-global (no Project check); only installing touches an Agent.
 *
 * The registry merges two sources: the index embedded in this package (the workspace's
 * server-module plugins: the sandbox backends and the market-only ones) and the one published by
 * the index repository. The published document
 * is cached, a failure to reach it is reported alongside the entries rather than emptying the
 * page, and a listing waits for it only briefly before answering without it — see
 * plugin/registry.ts for the three rules.
 */
import path from "node:path";
import { Hono } from "hono";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import {
  agentDir,
  installedPlugin,
  iconImage,
  McpServerNameTakenError,
  WorkbenchNameTakenError,
  assertPluginWorkbenchesInstallable,
  listInstalledWorkbenches,
  assertPluginMcpServersInstallable,
  installPlugin,
  listInstalledHooks,
  listInstalledMcpServers,
  listInstalledSkills,
  groupPlugins,
  libraryParts,
  readPackageCard,
  readPackageJson,
  ICON_CONTENT_TYPES,
  uninstallMcpServer,
  VERSION,
} from "@prismshadow/penguin-core";
import type { IconImage, NpmPackage } from "@prismshadow/penguin-core";
import type {
  AgentMcpServersResponse,
  AgentPluginsInstallResponse,
  PluginUninstallResponse,
  PluginDataResponse,
  PluginFilesResponse,
  PluginIndexEntry,
  PluginIndexResponse,
  PluginLibraryResponse,
  PluginReadmeResponse,
} from "../types.js";
import type { Clock } from "@prismshadow/penguin-library-sys";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import type { ModuleActor, PluginModules } from "../mechanisms.js";
import type { Access } from "@prismshadow/penguin-library-project";
import { filterMarketEntries } from "../feature-resolve.js";
import {
  BUILTIN_REGISTRY_SOURCE,
  builtinPluginRegistry,
  cachedRegistry,
  httpPluginRegistry,
  pluginProxyMirrors,
  localPluginDisplay,
  mergeIndexesWithOwners,
  readConfinedReadme,
  sanitizeRemoteEntryIcon,
} from "../registry.js";
import type {
  CachedRegistry,
  IndexDocumentEntry,
  IndexSnapshot,
  PluginRegistry,
} from "../registry.js";
import { indexMirrorRules } from "../mirror-settings.js";
import type { OfflineArchive } from "../offline-archives.js";
import {
  discoverBuiltinPlugins,
  isFormerBuiltin,
  isShippedCopy,
  PACKAGE_NAME,
  resolvePluginPackage,
  type PluginBase,
} from "../loader.js";
import { isBuiltinArchiveSpec, installedPackageDir, prefixDependencies } from "../install.js";
import { pluginArchiveResponse, unscopedName, zipPluginPackage } from "../plugin-archive.js";
import {
  migrateWorkbenches,
  serializeAgentWorkbenches,
} from "@prismshadow/penguin-library-workbench/migrate";
import type { AgentStateEngines } from "@prismshadow/penguin-library-workbench/engines";
import type { PluginLibrary } from "../library-module.js";
import { pluginPartsOn, uninstallAgentPlugin } from "../plugin-uninstall.js";
import { pluginDataOn } from "../plugin-data.js";
import type {
  PluginAgentConfig,
  PluginProcessConfig,
  PluginSessions,
  PluginUninstallWorkbenches,
} from "../ports.js";

/** What these route groups reach — bound by the server's plugin routes shim. */
export interface PluginsRouteDeps {
  /** The data root: where an Agent's installed parts live. */
  config: PluginProcessConfig;
  access: Access;
  /** The Agent's config service: existence checks, and the Skills template's placeholder write. */
  agentConfigService: PluginAgentConfig;
  /** Rebuilding the Agent's cached runtimes after a change. */
  manager: PluginSessions;
  library: PluginLibrary;
  /** An uninstall removes the plugin's workbenches the way a single removal does. */
  workbenches: PluginUninstallWorkbenches;
  /** Which engine records Agent State versions, once an older layout has moved into it; absent in standalone route tests. */
  engines?: Pick<AgentStateEngines, "current">;
  /** A plugin's server modules, brought along by an install (PRFC-0031); absent in tests that build these routes alone. */
  modules?: PluginModules;
  /** Refuses an install on the system Agent (409 `system_agent_closed`); the server binds it over its own AgentConfig. */
  refuseSystemAgentInstall: (projectId: string, agentId: string) => Promise<void>;
  /** Hot-updates `$PENGUIN_HOME/docs` when agent plugins change; absent in standalone route tests. */
  docsSync?: { sync(): Promise<unknown> };
  /** Tells the open tabs that what the Agent has installed changed; absent in standalone route tests. */
  installsChanged?: (projectId: string, agentId: string) => void;
}
import { errorBody, HttpError } from "@prismshadow/penguin-library-http/errors";
import {
  ICON_HEADERS,
  iconRef,
  iconResponse,
  iconRev,
} from "@prismshadow/penguin-library-http/icon-response";
import {
  badRequest,
  optionalStringArray,
  pathParam,
  readJson,
  requireValidId,
} from "@prismshadow/penguin-library-http/validate";
import { isValidId } from "@prismshadow/penguin-core/plugin";
import {
  agentHookIconRoute,
  agentSkillIconRoute,
  findLibraryPlugin,
  pluginFiles,
  resolveLibraryPlugins,
  toAgentMcpServerItem,
  toHookItem,
  toPluginItem,
  toSkillItem,
} from "../plugin-library.js";

/** A server name another owner holds, as the answer: what it is and who has it; nothing was written. */
async function refusingTakenNames<T>(install: () => Promise<T>): Promise<T> {
  try {
    return await install();
  } catch (err) {
    if (err instanceof WorkbenchNameTakenError)
      throw new HttpError(409, "workbench_name_taken", err.message);
    if (err instanceof McpServerNameTakenError) {
      throw new HttpError(409, "mcp_server_name_taken", err.message);
    }
    throw err;
  }
}

/**
 * Library listing: the files are the source of truth, checked for a change on every request
 * (core plugin/library-reader.ts). Every conversation a browser opens asks for it, so the check
 * must not hold up the conversation's own history.
 */
async function libraryResponse(library: PluginLibrary): Promise<PluginLibraryResponse> {
  return {
    penguinVersion: VERSION,
    groups: groupPlugins(await library.current()).map((group) => ({
      id: group.id,
      title: group.title,
      ...(group.titleZh !== undefined ? { titleZh: group.titleZh } : {}),
      plugins: group.plugins.map(toPluginItem),
    })),
  };
}

/** GET /api/plugins (any logged-in user; no Project check). */
export function pluginLibraryRoutes(library: PluginLibrary): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  app.get("/", async (c) => c.json(await libraryResponse(library)));
  // Everything one plugin ships, as text keyed by path, for the library detail view's file
  // browser (the listing never carries bodies or scripts).
  app.get("/:plugin/files", (c) => {
    const pluginName = c.req.param("plugin");
    const plugin = library.get(pluginName);
    if (!plugin) {
      throw new HttpError(404, "unknown_plugin", `Plugin is not in the library: ${pluginName}`);
    }
    return c.json({ files: pluginFiles(plugin) } satisfies PluginFilesResponse);
  });
  // The package's own README.md, for the detail dialog's description section — the file npm
  // shipped with the package, never a copy. Separate from the files above, which are what an
  // install writes into an Agent; a readme is about the package, and none of it is installed.
  app.get("/:plugin/readme", (c) => {
    const pluginName = c.req.param("plugin");
    const readme = library.readme(pluginName);
    if (readme === undefined) {
      throw new HttpError(404, "unknown_plugin", `Plugin is not in the library: ${pluginName}`);
    }
    if (readme === null) {
      throw new HttpError(404, "readme_not_found", `Plugin ${pluginName} ships no README.md`);
    }
    return c.json({ name: pluginName, readme } satisfies PluginReadmeResponse);
  });
  // The package as a zip — its directory as npm has it, without node_modules — which another
  // server's admin imports as it is. Any member: it is what the library already shows.
  app.get("/:plugin/archive", async (c) => {
    const pluginName = c.req.param("plugin");
    const pkg = library.packageOf(pluginName);
    if (pkg === undefined) {
      throw new HttpError(404, "unknown_plugin", `Plugin is not in the library: ${pluginName}`);
    }
    const zip = await zipPluginPackage(pkg.dir, unscopedName(pkg.packageName));
    return pluginArchiveResponse(zip, pkg.packageName, pkg.version);
  });
  // The plugin's icon, as the listing names it (`?rev=` is only its cache key). Any member: it is
  // what the listing already shows.
  app.get("/:plugin/icon", (c) => {
    const pluginName = c.req.param("plugin");
    const plugin = library.get(pluginName);
    if (!plugin) {
      throw new HttpError(404, "unknown_plugin", `Plugin is not in the library: ${pluginName}`);
    }
    return iconResponse(plugin.icon);
  });
  // Its full-colour icon, as the listing names it: the same answer as the icon's.
  app.get("/:plugin/color-icon", (c) => {
    const pluginName = c.req.param("plugin");
    const plugin = library.get(pluginName);
    if (!plugin) {
      throw new HttpError(404, "unknown_plugin", `Plugin is not in the library: ${pluginName}`);
    }
    return iconResponse(plugin.colorIcon);
  });
  return app;
}

/** /api/projects/:p/agents/:a/plugins: install is a Project-member operation. */
export function agentPluginsRoutes(deps: PluginsRouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const engineGetter = deps.engines !== undefined ? () => deps.engines!.current() : undefined;
  const actorOf = (c: { var: AppEnv["Variables"] }): ModuleActor => ({
    userId: c.var.user.userId,
    isAdmin: c.var.user.isAdmin,
  });
  /** How the library's server modules stand here for the Project, when this server knows them. */
  const modulesOf = async (projectId: string, viewer: ModuleActor) =>
    deps.modules !== undefined ? { modules: await deps.modules.status(projectId, viewer) } : {};
  app.get("/", async (c) => {
    const projectId = requireValidId(c, "projectId");
    const agentId = requireValidId(c, "agentId");
    deps.access.requireProjectAccess(c.var.user.userId, projectId);
    await deps.agentConfigService.requireExists(projectId, agentId);
    const root = deps.config.root;
    // Workbenches in the layout before Agent State are listed from where they move to.
    await migrateWorkbenches(agentDir(root, projectId, agentId), engineGetter);
    const [skills, hooks, servers, workbenches] = await Promise.all([
      listInstalledSkills(root, projectId, agentId),
      listInstalledHooks(root, projectId, agentId),
      listInstalledMcpServers(root, projectId, agentId).catch(() => []),
      listInstalledWorkbenches(root, projectId, agentId),
    ]);
    return c.json({
      skills: skills.map((s) => toSkillItem(s, agentSkillIconRoute(projectId, agentId, s.name))),
      hooks: hooks.map((h) => toHookItem(h, agentHookIconRoute(projectId, agentId, h.name))),
      mcpServers: servers.map(toAgentMcpServerItem),
      workbenches,
      ...(await modulesOf(projectId, actorOf(c))),
    } satisfies AgentPluginsInstallResponse);
  });

  app.post("/", async (c) => {
    const projectId = requireValidId(c, "projectId");
    const agentId = requireValidId(c, "agentId");
    deps.access.requireProjectAccess(c.var.user.userId, projectId);
    await deps.agentConfigService.requireExists(projectId, agentId);
    await deps.refuseSystemAgentInstall(projectId, agentId);
    const body = await readJson(c);
    // Each a library plugin's name, or the npm package name it was installed as.
    const refs = optionalStringArray(body, "names") ?? [];
    if (refs.length === 0) throw badRequest("names must be a non-empty array.");
    const skipModules = body.skipModules === true;
    // Verify every name up front before writing anything: an unknown name, or an MCP server
    // name the Agent already has from someone else, rejects the whole request rather than
    // leaving a half-installed state.
    const plugins = resolveLibraryPlugins(deps.library, refs);
    const names = plugins.map((p) => p.name);
    const root = deps.config.root;
    // Before the install: hold the per-Agent workbench barrier through migration, existence
    // checks, and plugin writes so concurrent uploads cannot race newly installed workbenches.
    await serializeAgentWorkbenches(agentDir(root, projectId, agentId), async () => {
      const pending = await migrateWorkbenches(agentDir(root, projectId, agentId), engineGetter);
      if (pending.length > 0) {
        const pendingLower = new Set(pending.map((id) => id.toLowerCase()));
        const conflict = plugins
          .flatMap((p) => p.workbenches ?? [])
          .find((w) => pendingLower.has(w.name.toLowerCase()));
        if (conflict !== undefined) {
          throw new HttpError(
            503,
            "workbench_migration_pending",
            `Workbench ${conflict.name} is awaiting migration; retry once the Git engine is ready.`,
          );
        }
      }
      await refusingTakenNames(async () => {
        await assertPluginMcpServersInstallable(root, projectId, agentId, plugins);
        await assertPluginWorkbenchesInstallable(root, projectId, agentId, plugins);
        for (const plugin of plugins) await installPlugin(root, projectId, agentId, plugin);
      });
    });
    // Core reads hook packages when a model context opens: a conversation that is running
    // would keep the old set — or none — until its next compaction. Rebuilding the runtime
    // re-reads them on its next idle access, so the plugin works from the next Task. MCP
    // servers, like the rest of system_config.yaml, join at the next model context.
    deps.manager.invalidateAgentRuntimes(projectId, agentId);
    // LAST of what needs this generation: the server modules may re-assemble the App. What
    // follows reads files and module statuses only, which survive the swap.
    const actor = actorOf(c);
    const moduleActions =
      deps.modules !== undefined && !skipModules
        ? await deps.modules.ensure(projectId, names, actor, "install", agentId)
        : [];
    void deps.docsSync?.sync().catch(() => {});
    deps.installsChanged?.(projectId, agentId);
    const [skills, hooks, servers, workbenches] = await Promise.all([
      listInstalledSkills(root, projectId, agentId),
      listInstalledHooks(root, projectId, agentId),
      listInstalledMcpServers(root, projectId, agentId),
      listInstalledWorkbenches(root, projectId, agentId),
    ]);
    return c.json(
      {
        workbenches,
        skills: skills.map((s) => toSkillItem(s, agentSkillIconRoute(projectId, agentId, s.name))),
        hooks: hooks.map((h) => toHookItem(h, agentHookIconRoute(projectId, agentId, h.name))),
        mcpServers: servers.map(toAgentMcpServerItem),
        ...(await modulesOf(projectId, actor)),
        ...(deps.modules !== undefined ? { moduleActions } : {}),
      } satisfies AgentPluginsInstallResponse,
      201,
    );
  });

  /**
   * The plugin's name, or the npm package name the library knows it by (`@scope/name`, sent with
   * its slash encoded): either is the one plugin. What is left must be a plugin name, the id its
   * parts are kept under.
   */
  const pluginNameOf = (c: Parameters<typeof pathParam>[0]): string => {
    const ref = pathParam(c, "name");
    const name = findLibraryPlugin(deps.library, ref)?.name ?? ref;
    if (!isValidId(name)) {
      throw new HttpError(404, "not_found", "Resource does not exist or you do not have access.");
    }
    return name;
  };

  // The data the plugin's workbenches keep on the Agent, measured for the uninstall confirm,
  // which keeps it unless asked to delete it.
  app.get("/:name/data", async (c) => {
    const projectId = requireValidId(c, "projectId");
    const agentId = requireValidId(c, "agentId");
    deps.access.requireProjectAccess(c.var.user.userId, projectId);
    const name = pluginNameOf(c);
    await deps.agentConfigService.requireExists(projectId, agentId);
    const root = deps.config.root;
    await migrateWorkbenches(agentDir(root, projectId, agentId), engineGetter);
    const { workbenches } = await pluginPartsOn(
      { root, library: deps.library },
      projectId,
      agentId,
      name,
    );
    return c.json({
      folders: await pluginDataOn(root, projectId, agentId, workbenches),
    } satisfies PluginDataResponse);
  });

  // Owner only, unlike an install: it takes the plugin's workbenches with their history — and,
  // with `?deleteData=1`, their data — which is the owner's call like deleting the Agent.
  app.delete("/:name", async (c) => {
    const projectId = requireValidId(c, "projectId");
    const agentId = requireValidId(c, "agentId");
    deps.access.requireProjectOwner(c.var.user.userId, projectId);
    const name = pluginNameOf(c);
    const deleteData = c.req.query("deleteData") === "1";
    await deps.agentConfigService.requireExists(projectId, agentId);
    const root = deps.config.root;
    const result = await serializeAgentWorkbenches(agentDir(root, projectId, agentId), async () => {
      // Workbenches in the layout before Agent State are found where they move to.
      const pending = await migrateWorkbenches(agentDir(root, projectId, agentId), engineGetter);
      if (pending.length > 0) {
        const legacyBase = path.join(agentDir(root, projectId, agentId), "workbenches");
        const ownedPending: string[] = [];
        for (const id of pending) {
          const from = await installedPlugin(path.join(legacyBase, id)).catch(() => null);
          if (from === name) ownedPending.push(id);
        }
        if (ownedPending.length > 0) {
          throw new HttpError(
            503,
            "workbench_migration_pending",
            `Workbenches awaiting migration before uninstall: ${ownedPending.join(", ")}`,
          );
        }
      }
      return uninstallAgentPlugin(
        { root, library: deps.library, workbenches: deps.workbenches },
        projectId,
        agentId,
        name,
        { deleteData },
      );
    });
    if (result === null) {
      throw new HttpError(
        404,
        "plugin_not_installed",
        `The agent has no part of plugin ${name} to uninstall.`,
      );
    }
    // Once, for every part: a conversation that is running is rebuilt on its next idle access
    // without the plugin's hooks, servers and Skills.
    deps.manager.invalidateAgentRuntimes(projectId, agentId);
    void deps.docsSync?.sync().catch(() => {});
    deps.installsChanged?.(projectId, agentId);
    return c.json(result satisfies PluginUninstallResponse);
  });

  return app;
}

/** /api/projects/:p/agents/:a/mcp-servers: an Agent's MCP servers, listed and removed one by one (Project members). */
export function agentMcpServersRoutes(deps: PluginsRouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get("/", async (c) => {
    const projectId = requireValidId(c, "projectId");
    const agentId = requireValidId(c, "agentId");
    deps.access.requireProjectAccess(c.var.user.userId, projectId);
    await deps.agentConfigService.requireExists(projectId, agentId);
    const servers = await listInstalledMcpServers(deps.config.root, projectId, agentId);
    return c.json({ servers: servers.map(toAgentMcpServerItem) } satisfies AgentMcpServersResponse);
  });

  app.delete("/:name", async (c) => {
    const projectId = requireValidId(c, "projectId");
    const agentId = requireValidId(c, "agentId");
    deps.access.requireProjectAccess(c.var.user.userId, projectId);
    const name = requireValidId(c, "name");
    await deps.agentConfigService.requireExists(projectId, agentId);
    if (!(await uninstallMcpServer(deps.config.root, projectId, agentId, name))) {
      throw new HttpError(404, "unknown_mcp_server", `The agent has no MCP server ${name}.`);
    }
    // Like an install: a conversation that is running is rebuilt on its next idle access.
    deps.manager.invalidateAgentRuntimes(projectId, agentId);
    void deps.docsSync?.sync().catch(() => {});
    deps.installsChanged?.(projectId, agentId);
    return c.body(null, 204);
  });

  return app;
}

export interface PluginRoutesOptions {
  /**
   * The published index sources to read, or null for builtin entries only (see IndexSources).
   * Read per listing: the sources are the plugin-index settings group, whose document a save
   * changes without a restart.
   */
  indexUrl?: () => readonly string[];
  /** Where packages are on this machine (plugin/loader.ts's pluginBases): for the builtin readmes, for every listed package's own display fields (localPluginDisplay), and for the shipped server modules nothing else lists (shippedEntries). */
  bases?: () => readonly PluginBase[];
  /** Overrides the resolved source list entirely; tests pass registries directly. */
  registries?: readonly PluginRegistry[];
  fetchImpl?: typeof fetch;
  /** The plugin library, which names the packages it lists: a shipped one it does not list is named here. */
  library?: Pick<PluginLibrary, "current">;
  clock?: Clock;
  /** The published index as the previous App last fetched it (see PluginRegistryRoutes.park). */
  seed?: IndexSnapshot | null;
  /** Receives the published index's cache and the URL it reads, so its document can be parked with its source. */
  onCache?: (cache: CachedRegistry, url: string) => void;
  /** This server's plugin prefix (`<root>/plugins`), whose server modules from a link or a zip the listing adds; none without it. */
  prefix?: () => string | null;
  /** The offline archives the build carries (plugin/offline-archives.ts): a listed entry with one says so. */
  offline?: () => readonly OfflineArchive[];
}

/**
 * The server modules an admin installed from a link or a zip: packages of the prefix that no
 * index lists and that core's kinds rule reads as server modules (a code entry, and modules its
 * table lists). Their row is their own package.json's npm fields, read by core's reader; the
 * listing then lets the package describe itself further (its card and its icon), as it does every
 * package on this machine. A package.json that will not read lists no row.
 */
async function prefixEntries(
  prefix: string | null,
  listed: ReadonlySet<string>,
): Promise<IndexDocumentEntry[]> {
  if (prefix === null) return [];
  const entries: IndexDocumentEntry[] = [];
  for (const [name, spec] of Object.entries(await prefixDependencies(prefix)).sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    if (isBuiltinArchiveSpec(spec) || listed.has(name) || !PACKAGE_NAME.test(name)) continue;
    const dir = installedPackageDir(prefix, name);
    if (!libraryParts(dir).modules) continue;
    const entry = ownEntry(name, dir);
    if (entry !== null) entries.push(entry);
  }
  return entries;
}

/**
 * The packages this build ships that neither an index nor the plugin library lists: the backup
 * plugin, or a package a hot-pushed library does not carry.
 * Listed as a prefix package is, so every page that names one names it as its own card does, in
 * both languages, with its icon: its package.json's npm fields here, its card and icon in the
 * listing. A shipped package the library lists (`inLibrary`) is named by the library, and one an
 * index lists keeps its row. With no library to ask (null), what the package carries decides: a
 * package of server modules alone is listed.
 */
async function shippedEntries(
  bases: readonly PluginBase[],
  listed: ReadonlySet<string>,
  inLibrary: ReadonlySet<string> | null,
): Promise<IndexDocumentEntry[]> {
  const entries: IndexDocumentEntry[] = [];
  for (const name of await discoverBuiltinPlugins(bases)) {
    if (listed.has(name) || inLibrary?.has(name) || !PACKAGE_NAME.test(name)) continue;
    const found = resolvePluginPackage(name, bases);
    if (found === null || !(await isShippedCopy(name, found.base))) continue;
    if (inLibrary === null) {
      const parts = libraryParts(found.dir);
      if (!parts.modules || parts.skills || parts.hooks || parts.mcp || parts.workbenches) continue;
    }
    const entry = ownEntry(name, found.dir);
    if (entry !== null) entries.push(entry);
  }
  return entries;
}

/**
 * A package's row from its own package.json's npm fields, read by core's reader, and the
 * category its card names; null when the package.json will not read. The listing lets the
 * package describe itself further (its card's names and descriptions, and its icon).
 */
function ownEntry(name: string, dir: string): IndexDocumentEntry | null {
  let manifest: NpmPackage;
  try {
    manifest = readPackageJson(dir).manifest;
  } catch {
    return null;
  }
  const { category } = readPackageCard(dir).card;
  return {
    name,
    version: manifest.version,
    description: manifest.description,
    authors: manifest.author === undefined ? [] : [manifest.author],
    license: manifest.license ?? "",
    ...(manifest.repository !== undefined ? { repository: manifest.repository } : {}),
    ...(manifest.homepage !== undefined ? { homepage: manifest.homepage } : {}),
    ...(manifest.keywords.length > 0 ? { keywords: manifest.keywords } : {}),
    ...(typeof category === "string" && category !== "" ? { categories: [category] } : {}),
    ...(manifest.compatible !== undefined ? { compatible: manifest.compatible } : {}),
  };
}

export function pluginRegistryRoutes(options: PluginRoutesOptions = {}): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  // The sources are read per listing, from the plugin-index settings group; the registries
  // for the list as last read are kept until the list changes, so the caches (and the park)
  // outlive a listing that changes nothing and a save rebuilds them without a restart.
  let current: { key: string; registries: readonly PluginRegistry[] } | null = null;
  let initialSeedAvailable = true;
  const registries = (): readonly PluginRegistry[] => {
    if (options.registries !== undefined) return options.registries;
    const mirrors = indexMirrorRules();
    const key = JSON.stringify({ urls: options.indexUrl?.() ?? [], mirrors });
    if (current === null || current.key !== key) {
      const useSeed = initialSeedAvailable;
      initialSeedAvailable = false;
      current = {
        key,
        registries: resolveRegistries(useSeed ? options : { ...options, seed: null }, mirrors),
      };
    }
    return current.registries;
  };
  const bases = options.bases ?? (() => []);
  const prefix = options.prefix ?? (() => null);
  /** The packages the plugin library lists, or null when it will not read: the listing stands without it. */
  const libraryPackages = async (): Promise<ReadonlySet<string> | null> => {
    try {
      const plugins = await options.library?.current({ recent: true });
      return plugins === undefined ? null : new Set(plugins.map((plugin) => plugin.packageName));
    } catch {
      return null;
    }
  };

  /** Local reader for prefix-only entries (ZIP uploads and `penguin plugin link` packages). */
  const localPrefixOwner: PluginRegistry = {
    source: BUILTIN_REGISTRY_SOURCE,
    index: async () => [],
    readme: async (name: string) => {
      const prefixDir = prefix();
      if (prefixDir === null) return null;
      return readConfinedReadme(installedPackageDir(prefixDir, name));
    },
  };

  /** Local reader for the build's own server modules no index lists (shippedEntries). */
  const localShippedOwner: PluginRegistry = builtinPluginRegistry(bases);

  /**
   * Every entry this deployment lists: the indexes', the prefix's own server modules, and the
   * packages the build ships that nothing else lists. A published index is never waited
   * for: what it has in hand lists, and while its first fetch is out the shipped entries list
   * without it — at once, with the network slow or gone — and its own join on a later read, once
   * the cache has them. A plugin the builds stopped shipping lists only while it is installed.
   */
  const listing = async () => {
    const {
      entries: indexed,
      failures,
      pending,
      owners,
    } = await mergeIndexesWithOwners(registries(), { waitForNetwork: false });
    const here = bases();
    const entries = indexed.filter((entry) => !isFormerBuiltin(entry.name, here));
    const listed = new Set(entries.map((e) => e.name));
    const own = await prefixEntries(prefix(), listed);
    for (const entry of own) {
      listed.add(entry.name);
      if (!owners.has(entry.name)) owners.set(entry.name, localPrefixOwner);
    }
    const shipped = await shippedEntries(here, listed, await libraryPackages());
    for (const entry of shipped) {
      if (!owners.has(entry.name)) owners.set(entry.name, localShippedOwner);
    }
    return { entries: [...entries, ...own, ...shipped], failures, pending, owners };
  };

  /**
   * One listed entry as the page reads it. A package on this machine describes itself: its own
   * card and icon win over what an index row says, so an installed package's card shows its icon
   * and both languages even where its index row carries neither. The icon is named by the route
   * below; an index row's own (raw SVG from the embedded index, or a remote URL pinned by
   * `iconIntegrity` and verified on demand by `/icon`) is never exposed as a raw third-party URL.
   */
  function pinnedRev(pin: string) {
    return createHash("sha256").update(pin).digest("hex").slice(0, 12);
  }
  /**
   * `tint`, for a remote image not fetched yet: what its row says it is (`iconTint`), since the
   * listing never waits on the image itself.
   */
  function registryImage(
    name: string,
    path: string,
    local?: IconImage,
    pin?: string,
    tint = false,
  ) {
    const route = `/api/plugins/registry/${path}?name=${encodeURIComponent(name)}`;
    if (local) return iconRef(route, local);
    if (!pin) return undefined;
    const rev = pinnedRev(pin);
    return { url: `${route}&rev=${rev}`, tint };
  }
  const described = async (
    entry: IndexDocumentEntry,
    here: readonly PluginBase[],
  ): Promise<{ entry: PluginIndexEntry; icon?: IconImage; colorIcon?: IconImage }> => {
    const { icon: rowIcon, iconTint, colorIcon: rowColor, colorIconIntegrity, ...row } = entry;
    const {
      icon: ownIcon,
      colorIcon,
      ...display
    } = await localPluginDisplay(entry.name, here, entry);
    const icon = ownIcon ?? (rowIcon && !entry.iconIntegrity ? indexRowIcon(rowIcon) : undefined);
    const mark = registryImage(
      entry.name,
      "icon",
      icon,
      rowIcon ? entry.iconIntegrity : undefined,
      iconTint === true,
    );
    const color = registryImage(
      entry.name,
      "color-icon",
      colorIcon,
      rowColor ? colorIconIntegrity : undefined,
    );
    return {
      entry: {
        ...row,
        ...display,
        ...(row.os !== undefined && !row.os.includes(process.platform) && { onlyOn: row.os }),
        ...(mark && { icon: mark }),
        ...(color && { colorIcon: color }),
      },
      ...(icon && { icon }),
      ...(colorIcon && { colorIcon }),
    };
  };

  app.get("/", async (c) => {
    if (c.req.query("retry") === "1") for (const registry of registries()) registry.askAgain?.();
    const { entries, failures, pending, owners } = await listing();
    // Default `GET /` stays unfiltered so direct `?plugin=` detail views and installed-package
    // update checks never lose hidden `internal` / non-host-target rows. Callers performing
    // marketplace browsing opt into display filtering via `?browse=1` (or explicit
    // `?showInternal=0` / `?showAllTargets=0`).
    const parseBool = (raw: string | undefined, fallback: boolean): boolean =>
      raw === "1" || raw === "true" ? true : raw === "0" || raw === "false" ? false : fallback;
    const browse = parseBool(c.req.query("browse"), false);
    const showInternalParam = c.req.query("showInternal");
    const showAllTargetsParam = c.req.query("showAllTargets");
    const legacyFilter =
      browse || !parseBool(showInternalParam, true) || !parseBool(showAllTargetsParam, true);
    const showInternal = legacyFilter ? parseBool(showInternalParam, false) : true;
    const showAllTargets = legacyFilter ? parseBool(showAllTargetsParam, false) : true;
    const showIncompatible = parseBool(c.req.query("showIncompatible"), !browse);
    const visibleEntries =
      showInternal && showAllTargets && showIncompatible
        ? entries
        : filterMarketEntries(entries, {
            showInternal,
            showAllTargets,
            showIncompatible,
            penguinVersion: VERSION,
          });
    const here = bases();
    // An entry the build carries an offline archive of installs without a registry, and says
    // what it carries before it is on this server (05 「安装从不卡住」).
    const archives = options.offline?.() ?? [];
    const plugins = (await Promise.all(visibleEntries.map((entry) => described(entry, here)))).map(
      (d) => {
        const archive = archives.find((a) => a.name === d.entry.name);
        // Which source listed it: the install guide says where the plugin comes from.
        const listedBy = owners.get(d.entry.name)?.source;
        const entry = listedBy !== undefined ? { ...d.entry, listedBy } : d.entry;
        return archive === undefined
          ? entry
          : {
              ...entry,
              offline: {
                version: archive.version,
                library: archive.library,
                modules: archive.modules,
              },
            };
      },
    );
    const body: PluginIndexResponse = { plugins, penguinVersion: VERSION, failures, pending };
    return c.json(body);
  });
  // A listed entry's icon, by the listing's rule: only entries this deployment lists, by a
  // package name, served from local files, embedded SVG, or the winning registry's verified pin.
  for (const kind of ["icon", "colorIcon"] as const) {
    app.get(kind === "icon" ? "/icon" : "/color-icon", async (c) => {
      const name = c.req.query("name");
      if (name === undefined || name === "") {
        return c.json(errorBody("bad_request", "name is required"), 400);
      }
      const requestedRev = c.req.query("rev");
      const { entries, owners } = await listing();
      const entry = PACKAGE_NAME.test(name) ? entries.find((e) => e.name === name) : undefined;
      if (!entry) return c.json(errorBody("not_found", "no such plugin icon"), 404);
      const local = (await described(entry, bases()))[kind];
      const pin = kind === "icon" ? entry.iconIntegrity : entry.colorIconIntegrity;
      const icon =
        local ??
        (entry[kind] && pin
          ? await owners
              .get(name)
              ?.icon?.(name, [entry], kind)
              .catch(() => null)
          : null);
      if (!icon) return c.json(errorBody("not_found", "no such plugin icon"), 404);
      const revMatches =
        requestedRev === iconRev(icon) ||
        (!local && pin !== undefined && requestedRev === pinnedRev(pin));
      if (!revMatches) {
        return new Response(new Uint8Array(icon.bytes), {
          status: 200,
          headers: {
            ...ICON_HEADERS,
            "Content-Type": ICON_CONTENT_TYPES[icon.format],
            "Cache-Control": "private, no-cache",
          },
        });
      }
      return iconResponse(icon);
    });
  }
  app.get("/readme", async (c) => {
    const name = c.req.query("name");
    if (name === undefined || name === "") {
      return c.json({ error: { code: "bad_request", message: "name is required" } }, 400);
    }
    // Only entries this deployment actually lists, by a package name (an index row's name is
    // not trusted to be one): answering for anything else would make the endpoint a probe of
    // what exists, or of what a path above a prefix holds.
    const { entries, owners } = await listing();
    const entry = PACKAGE_NAME.test(name) ? entries.find((e) => e.name === name) : undefined;
    if (entry === undefined) {
      return c.json({ error: { code: "not_found", message: "no such plugin" } }, 404);
    }
    // Prefer a locally installed copy's confined README.md when present (matching card/icon
    // precedence), otherwise ask only the winning source for this exact listed entry.
    const localFound = resolvePluginPackage(name, bases());
    const localReadme = localFound !== null ? await readConfinedReadme(localFound.dir) : null;
    const owner = owners.get(name);
    const readme =
      localReadme ??
      (owner !== undefined ? await owner.readme(name, [entry]).catch(() => null) : null);
    const body: PluginReadmeResponse = { name, readme };
    return c.json(body);
  });
  // A listed package on this server as a zip, for another server to import: the same listing
  // rule as the readme, and only what is here — the package as npm installed or shipped it.
  app.get("/archive", async (c) => {
    const name = c.req.query("name");
    if (name === undefined || name === "") {
      throw new HttpError(400, "bad_request", "name is required");
    }
    const { entries } = await listing();
    if (!PACKAGE_NAME.test(name) || !entries.some((e) => e.name === name)) {
      throw new HttpError(404, "not_found", "no such plugin");
    }
    const found = resolvePluginPackage(name, bases());
    if (found === null) {
      throw new HttpError(
        404,
        "plugin_not_here",
        `${name} is not on this server: install it to export it.`,
      );
    }
    let version = "";
    try {
      const raw = JSON.parse(await fs.readFile(found.manifest, "utf8")) as { version?: unknown };
      version = typeof raw.version === "string" ? raw.version : "";
    } catch {
      // A package.json that will not parse still zips; the file name goes without a version.
    }
    const zip = await zipPluginPackage(found.dir, unscopedName(name));
    return pluginArchiveResponse(zip, name, version);
  });
  return app;
}

/** An index row's raw SVG icon, read like an `icon.svg` file: none when it will not do. */
function indexRowIcon(svg: string): IconImage | undefined {
  const checked = iconImage(new TextEncoder().encode(svg), "icon.svg");
  return "icon" in checked ? checked.icon : undefined;
}

function resolveRegistries(
  options: PluginRoutesOptions,
  mirrors = indexMirrorRules(),
): PluginRegistry[] {
  const builtin = builtinPluginRegistry(options.bases);
  // The sources are read per listing, from the plugin-index settings group: a save changes
  // the list without a restart. Empty = builtin entries only (the switch off); a single URL is
  // the one-element list. Each address is its own registry, so the listing reports a down
  // source by its URL and the merge lets the earlier source win a name. The park carries one
  // snapshot — the first configured source's, the primary published index — so the seed and
  // the parking hook ride that one; a further source starts its own cache cold.
  const urls = options.indexUrl?.() ?? [];
  if (urls.length === 0) return [builtin];
  // The parked document goes through the remote rule too: it was fetched by a previous App,
  // which may not have dropped the icons. The park carries one snapshot — the first
  // configured source's, the primary published index — named by the URL it was fetched
  // from, and it seeds only that URL's registry: a saved change of the sources must not
  // hand the old source's entries to the new one. A further source starts its own cache
  // cold and answers its first fetch like any first page load.
  const seed = options.seed ?? null;
  const fetchImpl = options.fetchImpl ?? fetch;
  const remote = urls.map((url, i) => {
    // Only addresses that could actually serve this index affect the snapshot.
    // Enabling an npm mirror must not invalidate an unrelated private catalogue.
    const alternatives = pluginProxyMirrors(url, mirrors);
    const mirrorsKey = JSON.stringify(alternatives);
    const useSeed = i === 0 && seed?.url === url && (seed.mirrorsKey ?? "[]") === mirrorsKey;
    return cachedRegistry(
      httpPluginRegistry([url, ...alternatives], {
        fetchImpl,
        mirrors,
        ...(useSeed && seed?.effectiveBase !== undefined
          ? { initialEffectiveBase: seed.effectiveBase }
          : {}),
      }),
      {
        mirrorsKey,
        ...(options.clock !== undefined ? { clock: options.clock } : {}),
        // Only a snapshot the same URL and mirror policy fetched seeds this registry: a parked
        // document without its URL (v1 park) or from a changed mirror policy seeds nothing.
        seed: useSeed
          ? {
              at: seed!.at,
              url: seed!.url,
              mirrorsKey,
              ...(seed!.effectiveBase !== undefined ? { effectiveBase: seed!.effectiveBase } : {}),
              entries: seed!.entries.map(sanitizeRemoteEntryIcon),
            }
          : null,
      },
    );
  });
  if (remote.length > 0) options.onCache?.(remote[0]!, urls[0]!);
  return [builtin, ...remote];
}
