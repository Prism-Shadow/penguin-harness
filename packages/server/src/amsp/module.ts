/**
 * The Agent API's place in the platform tree: one group holding the per-Agent settings and keys
 * (AgentApiRepo, exported as the AgentApi mechanism for the Agent list, the API tab's routes and
 * the deletion cascades) and the public AMSP routes.
 *
 * The public group is contributed `auth: "none"` at order 5, with `/api/auth`, `/api/desktop`
 * and `/api/hmr`: ahead of the `/api/*` cookie gate, which `HttpModule` installs in front of the
 * first `auth: "user"` group (order 10 and up). The API tab's own routes are an ordinary
 * signed-in group, mounted beside the other Agent sub-groups (services/agent-routes.ts); its Try
 * it route is contributed here instead, as a second, signed-in group (try-route.ts), since it
 * runs the public group's handler with the same dependencies. Its order, one below the tab's
 * group, only fixes the mount order: that group has no catch-all to shadow it.
 */
import { Bind, Component, Module, Use } from "@prismshadow/penguin-core/kernel";
import type { Hono } from "hono";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import { AgentApiRepo } from "@prismshadow/penguin-library-agent-api/agent-api-repo";
import type { Channels, Clock, Log } from "../hmr/capabilities.js";
import { AgentApi, AgentApiScopeParticipant } from "@prismshadow/penguin-library-agent-api";
import type { ScopeNodes } from "@prismshadow/penguin-library-scope";
import type { AgentConfig } from "@prismshadow/penguin-library-agent/contract";
import type { Access } from "@prismshadow/penguin-library-project";
import type { Errors } from "@prismshadow/penguin-library-observability";
import type { SessionIndex } from "@prismshadow/penguin-library-session";
import type { Settings } from "@prismshadow/penguin-library-setting";
import type { Traces } from "@prismshadow/penguin-library-trace";
import type {
  SessionManager,
  Sessions,
  SessionServiceIface,
} from "@prismshadow/penguin-library-platform/session-manager";
import type { SessionService } from "@prismshadow/penguin-library-session/session-service";
import { amspRoutes } from "./routes.js";
import { agentApiTryRoutes } from "./try-route.js";

/**
 * The public `/api/amsp/v1` group: the gate, CORS, the run stream, the Session stream and the
 * Session routes (history, approvals, tasks); and
 * the API tab's Try it, the same run for the owner's sign-in.
 */
@Component({
  contributes: {
    "HttpModule.routes": [
      { id: "AmspRoutes.routes", prefix: "/api/amsp/v1", auth: "none", order: 5 },
      {
        id: "AmspRoutes.try",
        prefix: "/api/projects/:projectId/agents/:agentId/api/try",
        auth: "user",
        order: 224,
      },
    ],
  },
})
export class AmspRoutes {
  @Use() private readonly settings!: Settings;
  @Use() private readonly agentApi!: AgentApi;
  @Use() private readonly scopeNodes!: ScopeNodes;
  @Use() private readonly sessions!: SessionIndex;
  @Use() private readonly manager!: Sessions;
  @Use() private readonly sessionService!: SessionServiceIface;
  @Use() private readonly channels!: Channels;
  @Use() private readonly agentConfig!: AgentConfig;
  @Use() private readonly log!: Log;
  @Use() private readonly errors!: Errors;
  @Use() private readonly clock!: Clock;
  @Use() private readonly access!: Access;
  @Use() private readonly traces!: Traces;
  @Bind("AmspRoutes.routes") routes!: Hono<AppEnv>;
  @Bind("AmspRoutes.try") tryRoutes!: Hono<AppEnv>;

  setup() {
    const clock = this.clock;
    const deps = {
      settings: this.settings,
      agentApi: this.agentApi,
      scopeNodes: this.scopeNodes,
      sessions: this.sessions,
      manager: this.manager as SessionManager,
      sessionService: this.sessionService as SessionService,
      channels: this.channels,
      agentConfig: this.agentConfig,
      log: this.log,
      errors: this.errors,
      traceService: this.traces,
      now: () => clock.now(),
    };
    this.routes = amspRoutes(deps);
    this.tryRoutes = agentApiTryRoutes({ ...deps, access: this.access });
  }
}

/** The Agent API: per-Agent settings and keys in web.db, and the public AMSP routes. */
@Module({
  children: [AgentApiRepo, AgentApiScopeParticipant],
  exports: [AgentApi],
})
export class AgentApiModule {}
