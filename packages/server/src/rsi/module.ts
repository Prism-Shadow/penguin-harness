/**
 * The RSI API's place in the platform tree: the store (RsiRepo, exported as the RsiStore
 * mechanism), the merge service (RsiIngest) and the route groups over them.
 *
 * The public group is contributed `auth: "none"` at order 6, beside `/api/amsp/v1` and ahead of
 * the `/api/*` cookie gate, and `origin: "own"`: its callers are adapters, not pages, so the
 * same-origin write rule does not apply, and the group reads a Bearer and never a cookie. The
 * Project routes are an ordinary signed-in group.
 */
import { Bind, Component, Module, Use } from "@prismshadow/penguin-core/kernel";
import type { Hono } from "hono";
import type { AppEnv } from "../auth/middleware.js";
import type { Clock } from "../hmr/capabilities.js";
import type { AgentConfig } from "../mechanisms/agents.js";
import type { Access } from "@prismshadow/penguin-library-project";
import type { Errors } from "@prismshadow/penguin-library-observability";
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
  @Bind("RsiRoutes.public") publicRoutes!: Hono<AppEnv>;
  @Bind("RsiRoutes.admin") adminRoutes!: Hono<AppEnv>;

  setup() {
    const clock = this.clock;
    const now = () => clock.now();
    this.publicRoutes = rsiPublicRoutes({
      store: this.store,
      ingest: this.ingest,
      errors: this.errors,
      now,
    });
    this.adminRoutes = rsiAdminRoutes({
      store: this.store,
      ingest: this.ingest,
      access: this.access,
      agentConfig: this.agentConfig,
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
