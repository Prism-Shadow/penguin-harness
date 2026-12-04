import { randomBytes } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { BenchmarkStore } from "../benchmarks/store.js";
import { AdapterClient } from "../client/adapter-client.js";
import type { SsrfPolicy } from "../client/ssrf.js";
import { ExperimentEngine, type ExperimentDrivers } from "../experiments/engine.js";
import { RunEventBus } from "../experiments/events.js";
import { ProofKeyStore } from "../proof/key-store.js";
import type { RsiIngestService } from "../service/ingest.js";
import type { RsiRepo } from "../store/repo.js";
import { adminRoutes } from "./admin-routes.js";
import { consoleRoutes } from "./console-routes.js";
import { EdgeRefusal, inferPhase, v1ErrorResponse } from "./edge.js";
import { receiverRoutes } from "./receiver-routes.js";

export interface RsiAppDeps {
  repo: RsiRepo;
  ingest: RsiIngestService;
  adminToken: string;
  dataDir?: string;
  masterKey?: Buffer;
  ssrfPolicy?: SsrfPolicy;
  adapterClient?: AdapterClient;
  proofKeys?: ProofKeyStore;
  benchmarks?: BenchmarkStore;
  eventBus?: RunEventBus;
  experiments?: ExperimentEngine;
  experimentDrivers?: Partial<ExperimentDrivers>;
  now?: () => Date;
}

export function createRsiApp(deps: RsiAppDeps): Hono {
  const now = deps.now ?? (() => new Date());
  const masterKey = deps.masterKey ?? randomBytes(32);
  const ssrfPolicy: SsrfPolicy = deps.ssrfPolicy ?? {};
  const adapterClient = deps.adapterClient ?? new AdapterClient({ masterKey, ssrfPolicy });
  const proofKeys = deps.proofKeys ?? ProofKeyStore.createEphemeral(now);
  const benchmarks =
    deps.benchmarks ??
    new BenchmarkStore(deps.dataDir ?? path.join(os.tmpdir(), "rsi-server-ephemeral"));
  const eventBus = deps.eventBus ?? new RunEventBus();
  const experiments =
    deps.experiments ??
    new ExperimentEngine({
      repo: deps.repo,
      benchmarks,
      proofKeys,
      adapterClient,
      eventBus,
      now,
      drivers: deps.experimentDrivers,
    });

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
    adminRoutes({
      repo: deps.repo,
      ingest: deps.ingest,
      adminToken: deps.adminToken,
      masterKey,
      ssrfPolicy,
      proofKeys,
      now,
    }),
  );
  app.route(
    "/console/v1",
    consoleRoutes({
      repo: deps.repo,
      ingest: deps.ingest,
      adapterClient,
      benchmarks,
      experiments,
      proofKeys,
      eventBus,
      masterKey,
      ssrfPolicy,
      now,
    }),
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
