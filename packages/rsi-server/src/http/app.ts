import { Hono } from "hono";
import type { RsiIngestService } from "../service/ingest.js";
import type { RsiRepo } from "../store/repo.js";
import { adminRoutes } from "./admin-routes.js";
import { EdgeRefusal, inferPhase, v1ErrorResponse } from "./edge.js";
import { receiverRoutes } from "./receiver-routes.js";

export interface RsiAppDeps {
  repo: RsiRepo;
  ingest: RsiIngestService;
  adminToken: string;
  now?: () => Date;
}

export function createRsiApp(deps: RsiAppDeps): Hono {
  const now = deps.now ?? (() => new Date());
  const app = new Hono();
  app.onError((err, c) => {
    if (c.req.path === "/v1" || c.req.path.startsWith("/v1/")) return v1ErrorResponse(err, c);
    const text = err instanceof Error ? (err.stack ?? err.message) : String(err);
    console.error(`[rsi-server] Unhandled exception: ${text}`);
    return c.json({ error: { code: "internal", message: "Internal error." } }, 500);
  });
  app.get("/healthz", (c) => c.json({ ok: true, service: "rsi-server", protocol_version: "v1" }));
  app.route("/v1", receiverRoutes({ repo: deps.repo, ingest: deps.ingest, now }));
  app.route(
    "/admin/v1",
    adminRoutes({ repo: deps.repo, ingest: deps.ingest, adminToken: deps.adminToken, now }),
  );
  app.notFound((c) => {
    if (c.req.path === "/v1" || c.req.path.startsWith("/v1/")) {
      return v1ErrorResponse(
        new EdgeRefusal(
          404,
          "invalid_request",
          `No RSI endpoint ${c.req.method} ${c.req.path}.`,
          inferPhase(c.req.path),
        ),
        c,
      );
    }
    return c.json({ error: { code: "not_found", message: "Not found." } }, 404);
  });
  return app;
}
