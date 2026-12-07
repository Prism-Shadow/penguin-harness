/**
 * Plugins: the library this build ships, the registry a deployment lists, and what an
 * Agent has installed.
 *   GET    /api/plugins                                   # the built-in library by category (any logged-in user)
 *   GET    /api/plugins/:plugin/files                     # the files a library plugin ships, for the detail view's browser
 *   GET    /api/plugins/:plugin/readme                    # a library plugin's README.md, from its package root (404 without one)
 *   GET    /api/plugins/:plugin/archive                   # a library plugin's package as a zip, for another server to import
 *   GET    /api/plugins/:plugin/icon                      # a library plugin's icon, as an image (http/icon-response.ts)
 *   GET    /api/plugins/registry                          # the merged plugin index: the builtin entries, the published ones, and the server modules an admin installed from a link or a zip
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
  libraryParts,
  readPackageJson,
  ICON_CONTENT_TYPES,
  uninstallMcpServer,
} from "@prismshadow/penguin-core";
import type { IconImage, NpmPackage } from "@prismshadow/penguin-core";
import type {
  AgentMcpServersResponse,
  AgentPluginsInstallResponse,
  PluginUninstallResponse,
  PluginFilesResponse,
  PluginIndexEntry,
  PluginIndexResponse,
  PluginLibraryResponse,
  PluginReadmeResponse,
} from "../../api/types.js";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import type { ServerConfig } from "../../config.js";
import type { Config, Hmr } from "../../hmr/capabilities.js";
import type { AgentConfig } from "../../mechanisms/agents.js";
import type { ModuleActor, PluginModules } from "@prismshadow/penguin-library-plugin/mechanisms";
import type { Access } from "@prismshadow/penguin-library-project";
import type { Workbenches } from "../../mechanisms/workbenches.js";
import { pluginUninstallWorkbenches } from "../../plugin/platform-ports.js";
import type { PluginUninstallWorkbenches } from "@prismshadow/penguin-library-plugin/ports";
import type { Sessions as ManagerIface } from "../../runtime/session-manager.js";
import { Bind, Component, Use } from "@prismshadow/penguin-core/kernel";
import type { ClassCtx, Json } from "@prismshadow/penguin-core/kernel";
import { agentHooksRoutes } from "./hooks.js";
import { filterMarketEntries } from "@prismshadow/penguin-library-plugin/feature-resolve";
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
} from "@prismshadow/penguin-library-plugin/registry";
import { indexMirrorRules } from "@prismshadow/penguin-library-plugin/mirror-settings";
import { offlineArchives, type OfflineArchive } from "../../plugin/offline-archives.js";
import type {
  CachedRegistry,
  IndexDocumentEntry,
  IndexSnapshot,
  PluginRegistry,
} from "@prismshadow/penguin-library-plugin/registry";
import { IndexSources } from "@prismshadow/penguin-library-plugin/index-config";
import { PACKAGE_NAME, pluginBases, resolvePluginPackage } from "../../plugin/loader.js";
import type { PluginBase } from "../../plugin/loader.js";
import {
  installedPackageDir,
  pluginsPrefix,
  prefixDependencies,
} from "@prismshadow/penguin-library-plugin/install";
import {
  pluginArchiveResponse,
  unscopedName,
  zipPluginPackage,
} from "@prismshadow/penguin-library-plugin/plugin-archive";
import {
  migrateWorkbenches,
  serializeAgentWorkbenches,
} from "@prismshadow/penguin-library-workbench/migrate";
import type { AgentStateEngines } from "../../workbenches/engines.js";
import type { PluginLibrary } from "@prismshadow/penguin-library-plugin/library-module";
import { uninstallAgentPlugin } from "@prismshadow/penguin-library-plugin/plugin-uninstall";
import { refuseSystemAgentInstall } from "@prismshadow/penguin-library-agent/system-agent";

/** What these route groups reach — bound by their component below. */
export interface PluginsRouteDeps {
  config: ServerConfig;
  access: Access;
  agentConfigService: AgentConfig;
  manager: ManagerIface;
  library: PluginLibrary;
  /** An uninstall removes the plugin's workbenches the way a single removal does. */
  workbenches: PluginUninstallWorkbenches;
  /** Which engine records Agent State versions, once an older layout has moved into it. */
  engines: Pick<AgentStateEngines, "current">;
  /** A plugin's server modules, brought along by an install (PRFC-0031); absent in tests that build these routes alone. */
  modules?: PluginModules;
}
import { errorBody, HttpError } from "@prismshadow/penguin-library-http/errors";
import {
  ICON_HEADERS,
  iconRef,
  iconResponse,
  iconRev,
} from "@prismshadow/penguin-library-http/icon-response";
import { badRequest, optionalStringArray, readJson, requireValidId } from "../validate.js";
import {
  agentHookIconRoute,
  agentSkillIconRoute,
  pluginFiles,
  resolveLibraryPlugins,
  toAgentMcpServerItem,
  toHookItem,
  toPluginItem,
  toSkillItem,
} from "@prismshadow/penguin-library-plugin/plugin-library";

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

/** Library listing: the files are the source of truth — read fresh on every request (small files, infrequent requests, no caching). */
function libraryResponse(library: PluginLibrary): PluginLibraryResponse {
  return {
    groups: library.groups().map((group) => ({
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
  app.get("/", (c) => c.json(libraryResponse(library)));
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
  return app;
}

/** /api/projects/:p/agents/:a/plugins: install is a Project-member operation. */
export function agentPluginsRoutes(deps: PluginsRouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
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
    await migrateWorkbenches(agentDir(root, projectId, agentId), () => deps.engines.current());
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
    await refuseSystemAgentInstall(deps.agentConfigService, projectId, agentId);
    const body = await readJson(c);
    const names = optionalStringArray(body, "names") ?? [];
    if (names.length === 0) throw badRequest("names must be a non-empty array.");
    const skipModules = body.skipModules === true;
    // Verify every name up front before writing anything: an unknown name, or an MCP server
    // name the Agent already has from someone else, rejects the whole request rather than
    // leaving a half-installed state.
    const plugins = resolveLibraryPlugins(deps.library, names);
    const root = deps.config.root;
    // Before the install: hold the per-Agent workbench barrier through migration, existence
    // checks, and plugin writes so concurrent uploads cannot race newly installed workbenches.
    await serializeAgentWorkbenches(agentDir(root, projectId, agentId), async () => {
      const pending = await migrateWorkbenches(agentDir(root, projectId, agentId), () =>
        deps.engines.current(),
      );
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

  // Owner only, unlike an install: it takes the plugin's workbenches with their data and
  // history, which is the owner's call like deleting the Agent.
  app.delete("/:name", async (c) => {
    const projectId = requireValidId(c, "projectId");
    const agentId = requireValidId(c, "agentId");
    deps.access.requireProjectOwner(c.var.user.userId, projectId);
    const name = requireValidId(c, "name");
    await deps.agentConfigService.requireExists(projectId, agentId);
    const root = deps.config.root;
    const result = await serializeAgentWorkbenches(agentDir(root, projectId, agentId), async () => {
      // Workbenches in the layout before Agent State are found where they move to.
      const pending = await migrateWorkbenches(agentDir(root, projectId, agentId), () =>
        deps.engines.current(),
      );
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
    return c.body(null, 204);
  });

  return app;
}

/** The plugin library and the Agent-scoped install/uninstall groups, as one route component. */
@Component({
  contributes: {
    "HttpModule.routes": [
      { id: "PluginRoutes.library", prefix: "/api/plugins", auth: "user", order: 70 },
      {
        id: "PluginRoutes.agent-plugins",
        prefix: "/api/projects/:projectId/agents/:agentId/plugins",
        auth: "user",
        order: 222,
      },
      {
        id: "PluginRoutes.agent-hooks",
        prefix: "/api/projects/:projectId/agents/:agentId/hooks",
        auth: "user",
        order: 224,
      },
      {
        id: "PluginRoutes.agent-mcp-servers",
        prefix: "/api/projects/:projectId/agents/:agentId/mcp-servers",
        auth: "user",
        order: 226,
      },
    ],
  },
})
export class PluginRoutes {
  @Use() private readonly config!: Config;
  @Use() private readonly access!: Access;
  @Use() private readonly agentConfig!: AgentConfig;
  @Use() private readonly manager!: ManagerIface;
  @Use() private readonly library!: PluginLibrary;
  @Use() private readonly engines!: AgentStateEngines;
  @Use() private readonly workbenches!: Workbenches;
  @Use() private readonly pluginModules!: PluginModules;
  @Bind("PluginRoutes.library") libraryRoutes!: Hono<AppEnv>;
  @Bind("PluginRoutes.agent-plugins") pluginRoutes!: Hono<AppEnv>;
  @Bind("PluginRoutes.agent-hooks") hookRoutes!: Hono<AppEnv>;
  @Bind("PluginRoutes.agent-mcp-servers") mcpServerRoutes!: Hono<AppEnv>;
  setup() {
    const deps = {
      config: this.config,
      access: this.access,
      agentConfigService: this.agentConfig,
      manager: this.manager,
      library: this.library,
      engines: this.engines,
      workbenches: pluginUninstallWorkbenches(this.workbenches),
      modules: this.pluginModules,
    };
    this.libraryRoutes = pluginLibraryRoutes(this.library);
    this.pluginRoutes = agentPluginsRoutes(deps);
    this.hookRoutes = agentHooksRoutes(deps);
    this.mcpServerRoutes = agentMcpServersRoutes(deps);
  }
}

export interface PluginRoutesOptions {
  /**
   * The published index sources to read, or null for builtin entries only (see IndexSources).
   * Read per listing: the sources are the plugin-index settings group, whose document a save
   * changes without a restart.
   */
  indexUrl?: () => readonly string[];
  /** Where packages are on this machine (plugin/loader.ts's pluginBases): for the builtin readmes, and for every listed package's own display fields (localPluginDisplay). */
  bases?: () => readonly PluginBase[];
  /** Overrides the resolved source list entirely; tests pass registries directly. */
  registries?: readonly PluginRegistry[];
  fetchImpl?: typeof fetch;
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
  for (const name of Object.keys(await prefixDependencies(prefix)).sort()) {
    if (listed.has(name) || !PACKAGE_NAME.test(name)) continue;
    const dir = installedPackageDir(prefix, name);
    if (!libraryParts(dir).modules) continue;
    let manifest: NpmPackage;
    try {
      manifest = readPackageJson(dir).manifest;
    } catch {
      continue;
    }
    entries.push({
      name,
      version: manifest.version,
      description: manifest.description,
      authors: manifest.author === undefined ? [] : [manifest.author],
      license: manifest.license ?? "",
      ...(manifest.repository !== undefined ? { repository: manifest.repository } : {}),
      ...(manifest.homepage !== undefined ? { homepage: manifest.homepage } : {}),
      ...(manifest.keywords.length > 0 ? { keywords: manifest.keywords } : {}),
    });
  }
  return entries;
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

  /**
   * Every entry this deployment lists: the indexes' and the prefix's own server modules. A
   * published index is never waited for: what it has in hand lists, and while its first fetch is
   * out the shipped entries list without it — at once, with the network slow or gone — and its
   * own join on a later read, once the cache has them.
   */
  const listing = async () => {
    const { entries, failures, pending, owners } = await mergeIndexesWithOwners(registries(), {
      waitForNetwork: false,
    });
    const own = await prefixEntries(prefix(), new Set(entries.map((e) => e.name)));
    for (const entry of own) {
      if (!owners.has(entry.name)) owners.set(entry.name, localPrefixOwner);
    }
    return { entries: [...entries, ...own], failures, pending, owners };
  };

  /**
   * One listed entry as the page reads it. A package on this machine describes itself: its own
   * card and icon win over what an index row says, so an installed package's card shows its icon
   * and both languages even where its index row carries neither. The icon is named by the route
   * below; an index row's own (raw SVG from the embedded index, or a remote URL pinned by
   * `iconIntegrity` and verified on demand by `/icon`) is never exposed as a raw third-party URL.
   */
  const described = async (
    entry: IndexDocumentEntry,
    here: readonly PluginBase[],
  ): Promise<{ entry: PluginIndexEntry; icon?: IconImage }> => {
    const { icon: rowIcon, ...row } = entry;
    const { icon: ownIcon, ...display } = await localPluginDisplay(entry.name, here, entry);
    const hasPinnedRemoteIcon = rowIcon !== undefined && entry.iconIntegrity !== undefined;
    const icon =
      ownIcon ??
      (!hasPinnedRemoteIcon && rowIcon !== undefined ? indexRowIcon(rowIcon) : undefined);
    const route = `/api/plugins/registry/icon?name=${encodeURIComponent(entry.name)}`;
    const iconLink =
      icon !== undefined
        ? iconRef(route, icon)
        : hasPinnedRemoteIcon
          ? {
              url: `${route}&rev=${createHash("sha256").update(entry.iconIntegrity!).digest("hex").slice(0, 12)}`,
              tint: false,
            }
          : undefined;
    return {
      entry: { ...row, ...display, ...(iconLink !== undefined ? { icon: iconLink } : {}) },
      ...(icon !== undefined ? { icon } : {}),
    };
  };

  app.get("/", async (c) => {
    const { entries, failures, pending } = await listing();
    // Default `GET /` stays unfiltered so direct `?plugin=` detail views and installed-package
    // update checks never lose hidden `internal` / non-host-target rows. Callers performing
    // marketplace browsing opt into display filtering via `?browse=1` (or explicit
    // `?showInternal=0` / `?showAllTargets=0`).
    const browse = c.req.query("browse") === "1" || c.req.query("browse") === "true";
    const showInternalParam = c.req.query("showInternal");
    const showAllTargetsParam = c.req.query("showAllTargets");
    const applyFilter =
      browse ||
      showInternalParam === "0" ||
      showInternalParam === "false" ||
      showAllTargetsParam === "0" ||
      showAllTargetsParam === "false";
    const visibleEntries = applyFilter
      ? filterMarketEntries(entries, {
          showInternal: showInternalParam === "1" || showInternalParam === "true",
          showAllTargets: showAllTargetsParam === "1" || showAllTargetsParam === "true",
        })
      : entries;
    const here = bases();
    // An entry the build carries an offline archive of installs without a registry, and says
    // what it carries before it is on this server (05 「安装从不卡住」).
    const archives = options.offline?.() ?? [];
    const plugins = (await Promise.all(visibleEntries.map((entry) => described(entry, here)))).map(
      (d) => {
        const archive = archives.find((a) => a.name === d.entry.name);
        return archive === undefined
          ? d.entry
          : {
              ...d.entry,
              offline: {
                version: archive.version,
                library: archive.library,
                modules: archive.modules,
              },
            };
      },
    );
    const body: PluginIndexResponse = { plugins, failures, pending };
    return c.json(body);
  });
  // A listed entry's icon, by the listing's rule: only entries this deployment lists, by a
  // package name, served from local files, embedded SVG, or the winning registry's verified pin.
  app.get("/icon", async (c) => {
    const name = c.req.query("name");
    if (name === undefined || name === "") {
      return c.json(errorBody("bad_request", "name is required"), 400);
    }
    const requestedRev = c.req.query("rev");
    const { entries, owners } = await listing();
    const entry = PACKAGE_NAME.test(name) ? entries.find((e) => e.name === name) : undefined;
    let icon = entry === undefined ? undefined : (await described(entry, bases())).icon;
    let expectedRev = icon !== undefined ? iconRev(icon) : undefined;
    if (icon === undefined && entry !== undefined) {
      const owner = owners.get(name);
      const verified =
        owner?.icon !== undefined ? await owner.icon(name, [entry]).catch(() => null) : null;
      if (verified !== null) {
        icon = verified;
        expectedRev =
          entry.iconIntegrity !== undefined
            ? createHash("sha256").update(entry.iconIntegrity).digest("hex").slice(0, 12)
            : iconRev(verified);
      }
    }
    if (icon === undefined) return c.json(errorBody("not_found", "no such plugin icon"), 404);
    const revMatches =
      requestedRev !== undefined &&
      (requestedRev === expectedRev || requestedRev === iconRev(icon));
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
  // the list without a restart. Empty = builtin entries only (the switch off); a single URL
  // is the one-element list. Each address is its own registry, so the listing reports a down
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
  const mirrorsKey = JSON.stringify(mirrors);
  const seedMatches = (url: string): boolean =>
    seed !== null && seed.url === url && (seed.mirrorsKey ?? "[]") === mirrorsKey;
  const fetchImpl = options.fetchImpl ?? fetch;
  const remote = urls.map((url, i) => {
    const useSeed = i === 0 && seedMatches(url);
    return cachedRegistry(
      httpPluginRegistry([url, ...pluginProxyMirrors(url, mirrors)], {
        fetchImpl,
        mirrors,
        ...(useSeed && seed?.effectiveBase !== undefined
          ? { initialEffectiveBase: seed.effectiveBase }
          : {}),
      }),
      {
        mirrorsKey,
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

/**
 * The index the Plugins page reads: deployment-global, like the skill library. The published
 * document rides the swap: the successor's cache starts from what the last App fetched, so
 * a refresh that fails right after a push still lists what was known instead of reporting
 * the source unreachable.
 */
@Component({
  contributes: {
    "HttpModule.routes": [
      {
        id: "PluginRegistryRoutes.routes",
        prefix: "/api/plugins/registry",
        auth: "user",
        order: 69,
      },
    ],
  },
  context: {
    version: 2,
    schema: {
      "index?": {
        at: "number",
        entries: "unknown[]",
        "url?": "string",
        "mirrorsKey?": "string",
        "effectiveBase?": "string",
      },
    },
  },
})
export class PluginRegistryRoutes {
  @Use() private readonly config!: Config;
  @Use() private readonly hmr!: Hmr;
  @Use() private readonly sources!: IndexSources;
  @Bind("PluginRegistryRoutes.routes") routes!: Hono<AppEnv>;
  private cache: CachedRegistry | null = null;
  private cacheUrl: string | null = null;
  /** v1 parked without the snapshot's source URL; v2 names it. A v1 snapshot seeds nothing —
   * which source it came from is unknown, so handing it to a configured source is unsafe. */
  migrations = { 1: () => null };
  setup(_ctx: ClassCtx, context: Json) {
    const parked = (context as { index?: IndexSnapshot } | null)?.index;
    this.routes = pluginRegistryRoutes({
      indexUrl: () => this.sources.urls(),
      // Read per request: a push moves the shipped prefix to a new assets directory.
      bases: () => pluginBases(this.config.root, this.hmr.assetsDir()),
      prefix: () => pluginsPrefix(this.config.root),
      offline: () => offlineArchives(pluginBases(this.config.root, this.hmr.assetsDir())),
      seed: parked ?? null,
      onCache: (cache, url) => {
        this.cache = cache;
        this.cacheUrl = url;
      },
    });
  }

  park(): Json {
    const index = this.cache?.snapshot() ?? null;
    if (index === null) return null;
    // The snapshot carries the source URL, fetch-time mirror policy, and authorized redirect base.
    return { index } as unknown as Json;
  }
}
