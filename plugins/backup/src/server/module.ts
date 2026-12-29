/**
 * The backup plugin's server module: the routes of Settings › Server › Backup & move
 * (`/api/admin/backup`, ./routes.ts), each part's backup a download and its restore a handful of
 * routes the page and the CLI replay a backup file through.
 *
 * It reaches the host only through the plugin face (`@prismshadow/penguin-server/plugin`), bundled
 * into the plugin's dist (tsup.config.ts), and every write goes through a door the host already
 * has:
 * - the data root's layout (`DataLayout`), so every path follows the host's helpers;
 * - the Projects (`Projects`) and their config file (`ProjectConfigStore`, whose write drops the
 *   service's cached parse, so a restored config is read at once);
 * - the Agents' list, creation and State (`AgentLifecycle`, `AgentConfig`, the snapshot import
 *   `Snapshots`, and `Workbenches`, which lets an Agent's apps go while its State is replaced);
 * - the Trace index and the Sessions (`TraceIndex`, `TraceIndexStore`, `SessionIndex`), and the
 *   one path that lands a conversation (`Traces`);
 * - the time (`Clock`) and the process log (`Log`).
 * A Project and a plugin install are not here: the client makes them through the host's own
 * routes (`POST /api/projects`, `POST /api/projects/:projectId/plugins/installed`).
 */
import { Bind, Module, Use } from "@prismshadow/penguin-core/plugin";
import type { Hono } from "hono";
import type {
  AgentConfig,
  AgentLifecycle,
  AppEnv,
  Clock,
  DataLayout,
  Log,
  ProjectConfigStore,
  Projects,
  SessionIndex,
  Snapshots,
  TraceIndex,
  TraceIndexStore,
  Traces,
  Workbenches,
} from "@prismshadow/penguin-server/plugin";
import { APP_VERSION } from "../app-version.js";
import { writeAgentState } from "../parts/agent-state.js";
import { writePlugins } from "../parts/plugins.js";
import { writeProjects } from "../parts/projects.js";
import { writeTraces } from "../parts/traces.js";
import { backupRoutes } from "./routes.js";

@Module({
  contributes: {
    "HttpModule.routes": [
      {
        id: "BackupModule.routes",
        prefix: "/api/admin/backup",
        auth: "user",
        // After Storage (276).
        order: 277,
      },
    ],
  },
})
export class BackupModule {
  @Use() private readonly layout!: DataLayout;
  @Use() private readonly clock!: Clock;
  @Use() private readonly log!: Log;
  @Use() private readonly projects!: Projects;
  @Use() private readonly projectConfig!: ProjectConfigStore;
  @Use() private readonly agents!: AgentLifecycle;
  @Use() private readonly agentConfig!: AgentConfig;
  @Use() private readonly snapshots!: Snapshots;
  @Use() private readonly workbenches!: Workbenches;
  @Use() private readonly traceIndex!: TraceIndex;
  @Use() private readonly traceStore!: TraceIndexStore;
  @Use() private readonly sessions!: SessionIndex;
  @Use() private readonly traces!: Traces;
  @Bind("BackupModule.routes") routes!: Hono<AppEnv>;

  setup() {
    const warn = (line: string) => this.log.warn(line);
    const error = (line: string) => this.log.error(line);
    const projects = {
      layout: this.layout,
      projects: this.projects,
      projectConfig: this.projectConfig,
    };
    const agentState = {
      layout: this.layout,
      projects: this.projects,
      agents: this.agents,
      agentConfig: this.agentConfig,
      snapshots: this.snapshots,
      workbenches: this.workbenches,
      traceIndex: this.traceIndex,
      traceStore: this.traceStore,
      sessions: this.sessions,
      log: warn,
    };
    const traces = {
      layout: this.layout,
      projects: this.projects,
      agents: this.agents,
      agentConfig: this.agentConfig,
      traceIndex: this.traceIndex,
      traceStore: this.traceStore,
      sessions: this.sessions,
      traces: this.traces,
      clock: this.clock,
    };
    this.routes = backupRoutes({
      stream: {
        writers: {
          projects: (tar, summary) => writeProjects(projects, tar, summary),
          plugins: (tar, summary) => writePlugins(projects, tar, summary),
          "agent-state": (tar, summary) => writeAgentState(agentState, tar, summary),
          traces: (tar, summary) => writeTraces(traces, tar, summary),
        },
        appVersion: APP_VERSION,
        now: () => this.clock.now(),
        log: error,
      },
      projects,
      plugins: projects,
      agentState,
      traces,
    });
  }
}
