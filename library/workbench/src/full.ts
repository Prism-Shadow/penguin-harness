/** Agent-owned Workbenches. Directory-only hosts load the default plugin without this module. */
import {
  Bind,
  Component,
  Interface,
  Module,
  Use,
  type Opaque,
} from "@prismshadow/penguin-core/kernel";
import type { Hono } from "hono";
import type { AppEnv } from "@prismshadow/penguin-library-http/app-env";
import type { Paths } from "@prismshadow/penguin-library-http/host-ports";
import type { AgentConfig } from "@prismshadow/penguin-library-agent/contract";
import type { ProjectDataMigrations, UiPrefsStore } from "@prismshadow/penguin-library-setting";
import type { WorkbenchAccess, WorkbenchProjects } from "./ports.js";
import type { AgentStateEngines } from "./engines.js";
import { Workbenches } from "./mechanism.js";
import { WorkbenchService } from "./service.js";
import { migrateToRsiWorkbench } from "./rsi-workbench-migration.js";
import { appCenterRoutes, manifestRoutes, workbenchRoutes } from "./routes.js";

@Interface()
export abstract class WorkbenchManifestForwarder {
  abstract forwardManifest(
    projectId: string,
    agentId: string,
    machineId: string,
    id: string,
    tabKey: string | undefined,
  ): Promise<Opaque<"Response", Response> | null>;
}

@Component({
  contributes: {
    "HttpModule.routes": [
      {
        id: "WorkbenchManifestModule.routes",
        prefix: "/api/projects/:projectId/agents/:agentId/workbenches",
        auth: "none",
        order: 19,
      },
      {
        id: "WorkbenchesModule.routes",
        prefix: "/api/projects/:projectId/agents/:agentId/workbenches",
        auth: "user",
        order: 20,
      },
      {
        id: "WorkbenchesModule.appCenterRoutes",
        prefix: "/api/projects/:projectId/app-center",
        auth: "user",
        order: 20,
      },
    ],
  },
})
export class WorkbenchRoutes {
  @Use() private readonly access!: WorkbenchAccess;
  @Use() private readonly workbenches!: Workbenches;
  @Use() private readonly engines!: AgentStateEngines;
  @Use() private readonly paths!: Paths;
  @Use() private readonly agentConfig!: AgentConfig;
  @Use() private readonly prefs!: UiPrefsStore;
  @Use() private readonly projects!: WorkbenchProjects;
  @Use() private readonly forwarder!: WorkbenchManifestForwarder;
  @Bind("WorkbenchesModule.routes") routes!: Hono<AppEnv>;
  @Bind("WorkbenchesModule.appCenterRoutes") appCenterRoutes!: Hono<AppEnv>;
  /** The manifest on its own auth-less gate, ahead of the session gate — see manifestRoutes. */
  @Bind("WorkbenchManifestModule.routes") manifestRoutes!: Hono<AppEnv>;
  setup() {
    this.routes = workbenchRoutes({
      access: this.access,
      workbenches: this.workbenches,
      root: this.paths.root,
      agentConfig: this.agentConfig,
      engines: this.engines,
    });
    this.appCenterRoutes = appCenterRoutes({
      access: this.access,
      workbenches: this.workbenches,
      prefs: this.prefs,
      projects: this.projects,
    });
    this.manifestRoutes = manifestRoutes(
      this.workbenches,
      this.forwarder.forwardManifest.bind(this.forwarder),
    );
  }
}

/**
 * Runs the one-time RSI workbench migration once `DbModule` initializes schema and before
 * post-boot workbenches load.
 */
@Component({
  contributes: {
    "AppInitializersModule.init": [{ id: "workbenches.rsi-migration" }],
  },
})
export class RsiWorkbenchMigrationInitializer {
  @Use() private readonly paths!: Paths;
  @Use() private readonly dataMigrations!: ProjectDataMigrations;
  @Bind("workbenches.rsi-migration") migrate!: () => unknown;

  setup(): void {
    this.migrate = () =>
      migrateToRsiWorkbench({
        ledger: this.dataMigrations,
        root: this.paths.root,
        now: () => new Date().toISOString(),
        log: (line) => console.log(line),
      });
  }
}

/** Agent-owned Workbenches runtime and workbench HTTP routes over the Workbench plugin's AgentStateHistoryModule engines. */
@Module({
  children: [RsiWorkbenchMigrationInitializer, WorkbenchService, WorkbenchRoutes],
  exports: [Workbenches],
})
export class WorkbenchesModule {}
