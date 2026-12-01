/**
 * The RSI API's place in the platform tree: the store (RsiRepo, exported as the RsiStore
 * mechanism), the merge service (RsiIngest) and the route groups over them.
 *
 * The public group also serves the native Penguin Adapter (this server's own Sessions and Skills),
 * so it reaches the Session index, the Trace reader and the Agent State on disk.
 *
 * The public group is contributed `auth: "none"` at order 6, beside `/api/amsp/v1` and ahead of
 * the `/api/*` cookie gate, and `origin: "own"`: its callers are adapters, not pages, so the
 * same-origin write rule does not apply, and the group reads a Bearer and never a cookie. The
 * Project routes are an ordinary signed-in group.
 */
import { Bind, Component, Module, Use } from "@prismshadow/penguin-core/kernel";
import type { Hono } from "hono";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import type { Clock, Paths } from "../hmr/capabilities.js";
import type { AgentConfig } from "../mechanisms/agents.js";
import type { Sessions } from "../runtime/session-manager.js";
import type { Access } from "@prismshadow/penguin-library-project";
import type { Errors } from "@prismshadow/penguin-library-observability";
import type { SessionIndex } from "@prismshadow/penguin-library-session";
import type { Traces } from "@prismshadow/penguin-library-trace";
import { RsiRepo } from "@prismshadow/penguin-library-rsi/rsi-repo";
import { RsiStore } from "@prismshadow/penguin-library-rsi";
import { rsiAdminRoutes } from "./admin-routes.js";
import { RsiIngest, RsiIngestService } from "./ingest.js";
import { rsiPublicRoutes } from "./routes.js";

/** The public `/api/rsi/v1` group and the Project's `/api/projects/:projectId/rsi` group. */
@Component({
  contributes: {
    "HttpModule.routes": [
      {
        id: "RsiRoutes.public",
        prefix: "/api/rsi/v1",
        auth: "none",
        order: 6,
        origin: "own",
      },
      {
        id: "RsiRoutes.admin",
        prefix: "/api/projects/:projectId/rsi",
        auth: "user",
        order: 230,
      },
    ],
  },
})
export class RsiRoutes {
  @Use() private readonly store!: RsiStore;
  @Use() private readonly ingest!: RsiIngest;
  @Use() private readonly access!: Access;
  @Use() private readonly agentConfig!: AgentConfig;
  @Use() private readonly errors!: Errors;
  @Use() private readonly clock!: Clock;
  @Use() private readonly sessions!: SessionIndex;
  @Use() private readonly runtime!: Sessions;
  @Use() private readonly traces!: Traces;
  @Use() private readonly paths!: Paths;
  @Bind("RsiRoutes.public") publicRoutes!: Hono<AppEnv>;
  @Bind("RsiRoutes.admin") adminRoutes!: Hono<AppEnv>;

  setup() {
    const clock = this.clock;
    const now = () => clock.now();
    this.publicRoutes = rsiPublicRoutes({
      store: this.store,
      ingest: this.ingest,
      errors: this.errors,
      agentConfig: this.agentConfig,
      sessions: this.sessions,
      runtime: this.runtime,
      traces: this.traces,
      paths: this.paths,
      now,
    });
    this.adminRoutes = rsiAdminRoutes({
      store: this.store,
      ingest: this.ingest,
      access: this.access,
      agentConfig: this.agentConfig,
      paths: this.paths,
      now,
    });
  }
}

/** The RSI API: the rsi_* store in web.db and the blob files, the merge service, and the routes. */
@Module({
  children: [RsiRepo, RsiIngestService, RsiRoutes],
  exports: [RsiStore, RsiIngest],
})
export class RsiModule {}
