/**
 * The adapter's HTTP surface: `/healthz` and `/v1/*`. No CORS, no cookies.
 */
import { Hono } from "hono";
import type { AccessLevel, ConnectionMode, VisibilityMap } from "@prismshadow/rsi-protocol";
import type { AdapterDatabase } from "../db.js";
import type { HarnessDriver } from "../drivers/types.js";
import type { SkillEngine } from "../skills/engine.js";
import { errorResponse, HttpRefusal, refuse } from "./edge.js";
import type { StoredControlToken } from "./gate.js";
import { mountAdapterRoutes } from "./routes.js";

export interface AdapterAppOptions {
  driver: HarnessDriver;
  engine: SkillEngine;
  db: AdapterDatabase;
  sourceId: string;
  agentId?: string;
  connectionModes: readonly ConnectionMode[];
  accessLevel: AccessLevel;
  defaultVisibility: VisibilityMap;
  tokens: readonly StoredControlToken[];
}

export function createAdapterApp(options: AdapterAppOptions): Hono {
  const app = new Hono();
  app.onError((err, c) => {
    if (err instanceof HttpRefusal) return refuse(c, err.status, err.code, err.message, err.phase);
    return errorResponse(c, err);
  });
  app.get("/healthz", (c) =>
    c.json({
      ok: true,
      service: "rsi-adapter",
      harness_type: options.driver.harnessType,
      protocol_version: "v1",
    }),
  );
  mountAdapterRoutes(app, options);
  return app;
}
