/**
 * `GET /api/health`: the platform's own liveness answer — public, no credential, no state
 * read. A monitor (or a shell script) that can reach the port asks whether the process
 * serves requests at all; everything more specific than that (the version, the handshake's
 * boot identity) sits behind the usual gates on its own prefix. Mounted by the HTTP core
 * (HttpCoreModule), whose groups it joins as the one that asks nothing of anything.
 */
import { Hono } from "hono";
import { Bind, Component } from "@prismshadow/penguin-core/kernel";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";

/** The route group's own app. */
export function healthRoutes(): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  app.get("/", (c) => c.json({ ok: true }));
  return app;
}

@Component({
  contributes: {
    "HttpModule.routes": [
      { id: "HealthRoutes.routes", prefix: "/api/health", auth: "none", order: 4 },
    ],
  },
})
export class HealthRoutes {
  @Bind("HealthRoutes.routes") routes!: Hono<AppEnv>;
  setup() {
    this.routes = healthRoutes();
  }
}
