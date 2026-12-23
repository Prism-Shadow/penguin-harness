import { Bind, Component, Use } from "@prismshadow/penguin-core/kernel";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import type { Hono } from "hono";
import type { Clock, Config, Paths } from "../hmr/capabilities.js";
import { memoryRoutes } from "@prismshadow/penguin-library-agent/routes/memory";
import { agentSkillsRoutes } from "@prismshadow/penguin-library-plugin/routes/skills";
import { agentArchiveRoutes } from "@prismshadow/penguin-library-agent/routes/agent-archive";
import type { AgentStateEngines } from "@prismshadow/penguin-library-workbench/engines";
import { agentTracesRoutes } from "@prismshadow/penguin-library-trace/routes";
import { agentApiRoutes } from "@prismshadow/penguin-library-agent/routes/agent-api";
import { agentAvatarRoutes } from "@prismshadow/penguin-library-agent/routes/agent-avatar";
import {
  migrateWorkbenches,
  serializeAgentWorkbenches,
} from "@prismshadow/penguin-library-workbench/migrate";
import { ensureWorkbenchLinkTarget } from "@prismshadow/penguin-library-workbench/migrate-state";
import { mintAgentApiKey } from "../amsp/keys.js";
import { APPROVAL_MODES } from "../http/routes/sessions.js";
import type { AgentApi } from "@prismshadow/penguin-library-agent-api";
import { installsChanged } from "./installs-changed.js";
import type {
  AgentConfig,
  AgentLifecycle,
  Memory,
  Snapshots,
} from "@prismshadow/penguin-library-agent/contract";
import type {
  Access,
  ProjectConfigStore,
  ProjectEvents,
} from "@prismshadow/penguin-library-project";
import type { Settings } from "@prismshadow/penguin-library-setting";
import type { SessionIndex } from "@prismshadow/penguin-library-session";
import type { TraceIndex, TraceIndexStore, Traces } from "@prismshadow/penguin-library-trace";
import type { Workbenches } from "@prismshadow/penguin-library-workbench";
import type { DocsSync } from "./docs-sync.js";

/**
 * The Agent-scoped route groups: memory, skills, the API tab's settings and keys, the Agent's
 * own avatar, export and import, and traces. The route factories live in the agent domain
 * package (@prismshadow/penguin-library-agent/routes/*); this component stays on the server
 * (the handshake pattern) because it binds what that package sits below: the skills routes
 * (still server code here) and the server-owned key mint, approval modes and workbench
 * migration helpers the factories take as deps.
 */
@Component({
  contributes: {
    "HttpModule.routes": [
      {
        id: "agents.memory",
        prefix: "/api/projects/:projectId/agents/:agentId/memory",
        auth: "user",
        order: 190,
      },
      {
        id: "agents.skills",
        prefix: "/api/projects/:projectId/agents/:agentId/skills",
        auth: "user",
        order: 220,
      },
      {
        id: "agents.api",
        prefix: "/api/projects/:projectId/agents/:agentId/api",
        auth: "user",
        order: 225,
      },
      {
        id: "agents.avatar",
        prefix: "/api/projects/:projectId/agents/:agentId/avatar",
        auth: "user",
        order: 228,
      },
      {
        id: "agents.archive",
        prefix: "/api/projects/:projectId/agents",
        auth: "user",
        order: 230,
      },
      {
        id: "agents.traces",
        prefix: "/api/projects/:projectId/agents/:agentId/traces",
        auth: "user",
        order: 240,
      },
    ],
  },
})
export class AgentRoutes {
  @Use() private readonly config!: Config;
  @Use() private readonly paths!: Paths;
  @Use() private readonly access!: Access;
  @Use() private readonly agentConfig!: AgentConfig;
  @Use() private readonly memory!: Memory;
  @Use() private readonly snapshots!: Snapshots;
  @Use() private readonly traces!: Traces;
  @Use() private readonly agentApi!: AgentApi;
  @Use() private readonly projectConfig!: ProjectConfigStore;
  @Use() private readonly clock!: Clock;
  @Use() private readonly settings!: Settings;
  @Use() private readonly workbenches!: Workbenches;
  @Use() private readonly engines!: AgentStateEngines;
  @Use() private readonly agents!: AgentLifecycle;
  @Use() private readonly traceIndex!: TraceIndex;
  @Use() private readonly traceStore!: TraceIndexStore;
  @Use() private readonly sessions!: SessionIndex;
  @Use() private readonly docsSync!: DocsSync;
  @Use() private readonly projectEvents!: ProjectEvents;
  @Bind("agents.memory") memoryRoutes!: Hono<AppEnv>;
  @Bind("agents.skills") skillsRoutes!: Hono<AppEnv>;
  @Bind("agents.api") apiRoutes!: Hono<AppEnv>;
  @Bind("agents.avatar") avatarRoutes!: Hono<AppEnv>;
  @Bind("agents.archive") archiveRoutes!: Hono<AppEnv>;
  @Bind("agents.traces") tracesRoutes!: Hono<AppEnv>;

  setup() {
    const access = this.access;
    const agentConfigService = this.agentConfig;
    this.memoryRoutes = memoryRoutes({
      memoryService: this.memory,
      sessions: this.sessions,
      access,
    });
    this.skillsRoutes = agentSkillsRoutes({
      agentConfigService,
      config: this.config,
      access,
      docsSync: this.docsSync,
      installsChanged: installsChanged(this.projectEvents),
    });
    const clock = this.clock;
    this.apiRoutes = agentApiRoutes({
      agentApi: this.agentApi,
      projectConfig: this.projectConfig,
      agentConfigService,
      access,
      settings: this.settings,
      now: () => clock.now(),
      mint: mintAgentApiKey,
      approvalModes: APPROVAL_MODES,
    });
    this.avatarRoutes = agentAvatarRoutes({
      root: this.paths.root,
      agentConfigService,
      access,
    });
    this.archiveRoutes = agentArchiveRoutes({
      root: this.paths.root,
      access,
      agentConfig: agentConfigService,
      agents: this.agents,
      snapshots: this.snapshots,
      traces: this.traces,
      workbenches: this.workbenches,
      traceIndex: this.traceIndex,
      traceStore: this.traceStore,
      sessions: this.sessions,
      now: () => clock.now(),
      migrateWorkbenches: (dir) => migrateWorkbenches(dir, () => this.engines.current()),
      serializeAgentWorkbenches,
      ensureWorkbenchLinkTarget,
    });
    this.tracesRoutes = agentTracesRoutes({
      agentConfigService,
      access,
      traceService: this.traces,
    });
  }
}
