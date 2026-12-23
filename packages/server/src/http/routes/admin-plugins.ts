/**
 * The administrator's server-wide plugin verbs moved to the plugin domain package
 * (@prismshadow/penguin-library-plugin/routes/admin-plugins); this file keeps the component
 * that binds the moved routes to the server's capabilities, and re-exports the moved factory
 * so the server's own import paths keep working.
 */
import type { DatabaseSync } from "node:sqlite";
import { Hono } from "hono";
import { Bind, Component, Use } from "@prismshadow/penguin-core/kernel";
import { ProjectConfigStore } from "@prismshadow/penguin-library-project";
import type { ProjectEvents } from "@prismshadow/penguin-library-project";
import { MachinesRepo } from "@prismshadow/penguin-library-machine/machine";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import type { Config, Db, Hmr, Log, ReassemblyChange } from "../../hmr/capabilities.js";
import type { AgentConfig } from "@prismshadow/penguin-library-agent/contract";
import type { PluginPackages } from "@prismshadow/penguin-library-plugin/mechanisms";
import type { Workbenches } from "@prismshadow/penguin-library-workbench";
import type { PluginLibrary } from "@prismshadow/penguin-library-plugin/library-module";
import { pluginBases, readPluginClosure } from "@prismshadow/penguin-library-plugin/loader";
import type { Sessions as ManagerIface } from "@prismshadow/penguin-library-platform/session-manager";
import { pluginUninstallWorkbenches } from "../../plugin/platform-ports.js";
import { installsChanged } from "../../services/installs-changed.js";
import { PluginServerUninstall } from "@prismshadow/penguin-library-plugin/plugin-server-uninstall";

import { adminPluginRoutes } from "@prismshadow/penguin-library-plugin/routes/admin-plugins";
export { adminPluginRoutes } from "@prismshadow/penguin-library-plugin/routes/admin-plugins";

@Component({
  contributes: {
    "HttpModule.routes": [
      {
        id: "AdminPluginRoutes.routes",
        prefix: "/api/admin/plugins",
        auth: "user",
        order: 47,
      },
    ],
  },
})
export class AdminPluginRoutes {
  readonly #apply: (change: ReassemblyChange) => Promise<boolean>;

  constructor(apply: (change: ReassemblyChange) => Promise<boolean>) {
    this.#apply = apply;
  }

  @Use() private readonly config!: Config;
  @Use() private readonly hmr!: Hmr;
  @Use() private readonly db!: Db;
  @Use() private readonly log!: Log;
  @Use() private readonly projectConfig!: ProjectConfigStore;
  @Use() private readonly agentConfig!: AgentConfig;
  @Use() private readonly library!: PluginLibrary;
  @Use() private readonly workbenches!: Workbenches;
  @Use() private readonly manager!: ManagerIface;
  @Use() private readonly packages!: PluginPackages;
  @Use() private readonly projectEvents!: ProjectEvents;
  @Bind("AdminPluginRoutes.routes") routes!: Hono<AppEnv>;
  setup() {
    const root = this.config.root;
    const machineId = new MachinesRepo(this.db as unknown as DatabaseSync).ownId();
    const hmr = this.hmr;
    const projectConfig = this.projectConfig;
    const agentConfig = this.agentConfig;
    const manager = this.manager;
    const changed = installsChanged(this.projectEvents);
    const log = this.log;
    this.routes = adminPluginRoutes(
      new PluginServerUninstall({
        root,
        machineId,
        bases: () => pluginBases(root, hmr.assetsDir()),
        library: this.library,
        workbenches: pluginUninstallWorkbenches(this.workbenches),
        projectConfig: {
          getPluginTables: (projectId) => projectConfig.getPluginTables(projectId),
          setPluginTables: async (projectId, tables) => {
            await projectConfig.setPluginTables(projectId, tables);
          },
          getName: (projectId) => projectConfig.getName(projectId),
        },
        agentName: async (projectId, agentId) =>
          (await agentConfig.readCardMeta(projectId, agentId)).name,
        apply: this.#apply,
        closure: () => readPluginClosure(root, machineId),
        removePackage: (name) => this.packages.remove(root, name),
        invalidate: (projectId, agentId) => {
          manager.invalidateAgentRuntimes(projectId, agentId);
          changed(projectId, agentId);
        },
        log: (line) => log.line(line),
      }),
    );
  }
}
