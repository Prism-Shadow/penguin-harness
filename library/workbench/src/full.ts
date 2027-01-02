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
import type { Config, Paths } from "@prismshadow/penguin-library-http/host-ports";
import { publicOriginOf } from "@prismshadow/penguin-library-http/public-origin";
import type { AgentConfig } from "@prismshadow/penguin-library-agent/contract";
import type { ProjectDataMigrations, UiPrefsStore } from "@prismshadow/penguin-library-setting";
import type { WorkbenchAccess, WorkbenchProjects } from "./ports.js";
import type { AgentStateHistory } from "@prismshadow/penguin-library-agent-state";
import { Workbenches } from "./mechanism.js";
import { WorkbenchService } from "./service.js";
import { migrateToRsiWorkbench } from "./rsi-workbench-migration.js";
import { appCenterRoutes, manifestRoutes, workbenchFrames, workbenchRoutes } from "./routes.js";

/** Resolves the isolated site origin for one workbench frame partition. */
@Interface()
export abstract class WorkbenchFrameOrigin {
  abstract resolve(parentOrigin: string, partition: string): string | null;
}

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
        id: "WorkbenchesModule.frames",
        prefix: "/workbench-frame",
        auth: "none",
        order: 19,
      },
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
  @Use() private readonly config!: Config;
  @Use() private readonly frameOrigin!: WorkbenchFrameOrigin;
  @Use() private readonly access!: WorkbenchAccess;
  @Use() private readonly workbenches!: Workbenches;
  @Use() private readonly historyStore!: AgentStateHistory;
  @Use() private readonly paths!: Paths;
  @Use() private readonly agentConfig!: AgentConfig;
  @Use() private readonly prefs!: UiPrefsStore;
  @Use() private readonly projects!: WorkbenchProjects;
  @Use() private readonly forwarder!: WorkbenchManifestForwarder;
  @Bind("WorkbenchesModule.frames") frames!: Hono<AppEnv>;
  @Bind("WorkbenchesModule.routes") routes!: Hono<AppEnv>;
  @Bind("WorkbenchesModule.appCenterRoutes") appCenterRoutes!: Hono<AppEnv>;
  /** The manifest on its own auth-less gate, ahead of the session gate — see manifestRoutes. */
  @Bind("WorkbenchManifestModule.routes") manifestRoutes!: Hono<AppEnv>;
  setup() {
    const frames = workbenchFrames(this.workbenches, (c, partition) => {
      const parent = publicOriginOf(c, this.config.trustProxy);
      return { parent, origin: this.frameOrigin.resolve(parent, partition) };
    });
    this.frames = frames.assets;
    this.routes = workbenchRoutes({
      openFrame: frames.open,
      access: this.access,
      workbenches: this.workbenches,
      root: this.paths.root,
      agentConfig: this.agentConfig,
      historyStore: this.historyStore,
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
        log: (line) => console.log(line),
      });
  }
}

/** Agent-owned Workbenches runtime and workbench HTTP routes. */
@Module({
  children: [RsiWorkbenchMigrationInitializer, WorkbenchService, WorkbenchRoutes],
  exports: [Workbenches],
})
export class WorkbenchesModule {}
