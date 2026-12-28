/**
 * The plugins routes moved to the plugin library package
 * (@prismshadow/penguin-library-plugin/routes/plugins): the route factories take their
 * capabilities as flat structural ports. This file keeps the components that bind those ports
 * to the platform's capabilities — the Agent-scoped group's install refusal over the server's
 * own AgentConfig, the registry group's published-index park — and re-exports the moved
 * shapes so the server's own import paths keep working.
 */
import type { Hono } from "hono";
import { Bind, Component, Use } from "@prismshadow/penguin-core/kernel";
import type { ClassCtx, Json } from "@prismshadow/penguin-core/kernel";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import type { Clock, Config, Hmr } from "../../hmr/capabilities.js";
import type { AgentConfig } from "@prismshadow/penguin-library-agent/contract";
import type { Access } from "@prismshadow/penguin-library-project";
import type { Workbenches } from "@prismshadow/penguin-library-workbench";
import type { AgentStateEngines } from "@prismshadow/penguin-library-workbench/engines";
import { pluginUninstallWorkbenches } from "../../plugin/platform-ports.js";
import type { Sessions as ManagerIface } from "@prismshadow/penguin-library-platform/session-manager";
import { refuseSystemAgentInstall } from "@prismshadow/penguin-library-agent/system-agent";
import type { DocsSync } from "../../services/docs-sync.js";
import type { PluginModules } from "@prismshadow/penguin-library-plugin/mechanisms";
import type { PluginLibrary } from "@prismshadow/penguin-library-plugin/library-module";
import { pluginBases } from "@prismshadow/penguin-library-plugin/loader";
import { offlineArchives } from "@prismshadow/penguin-library-plugin/offline-archives";
import { pluginsPrefix } from "@prismshadow/penguin-library-plugin/install";
import { IndexSources } from "@prismshadow/penguin-library-plugin/index-config";
import type { CachedRegistry, IndexSnapshot } from "@prismshadow/penguin-library-plugin/registry";
import type { HookConsent } from "@prismshadow/penguin-library-plugin/hook-consent";
import { agentHookConsentRoutes } from "@prismshadow/penguin-library-plugin/routes/hook-consent";
import { agentHooksRoutes } from "@prismshadow/penguin-library-plugin/routes/hooks";
import {
  agentMcpServersRoutes,
  agentPluginsRoutes,
  pluginLibraryRoutes,
  pluginRegistryRoutes,
} from "@prismshadow/penguin-library-plugin/routes/plugins";

export {
  agentMcpServersRoutes,
  agentPluginsRoutes,
  pluginLibraryRoutes,
  pluginRegistryRoutes,
} from "@prismshadow/penguin-library-plugin/routes/plugins";
export type {
  PluginRoutesOptions,
  PluginsRouteDeps,
} from "@prismshadow/penguin-library-plugin/routes/plugins";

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
        id: "PluginRoutes.agent-hook-consent",
        prefix: "/api/projects/:projectId/agents/:agentId/hook-consent",
        auth: "user",
        order: 225,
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
  @Use() private readonly docsSync!: DocsSync;
  @Use() private readonly consent!: HookConsent;
  @Bind("PluginRoutes.library") libraryRoutes!: Hono<AppEnv>;
  @Bind("PluginRoutes.agent-plugins") pluginRoutes!: Hono<AppEnv>;
  @Bind("PluginRoutes.agent-hooks") hookRoutes!: Hono<AppEnv>;
  @Bind("PluginRoutes.agent-hook-consent") hookConsentRoutes!: Hono<AppEnv>;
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
      docsSync: this.docsSync,
      consent: this.consent,
      refuseSystemAgentInstall: (projectId: string, agentId: string) =>
        refuseSystemAgentInstall(this.agentConfig, projectId, agentId),
    };
    this.libraryRoutes = pluginLibraryRoutes(this.library);
    this.pluginRoutes = agentPluginsRoutes(deps);
    this.hookRoutes = agentHooksRoutes(deps);
    this.hookConsentRoutes = agentHookConsentRoutes(deps);
    this.mcpServerRoutes = agentMcpServersRoutes(deps);
  }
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
  @Use() private readonly clock!: Clock;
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
      clock: this.clock,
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
