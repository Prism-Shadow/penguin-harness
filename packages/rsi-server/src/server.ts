import { serve } from "@hono/node-server";
import {
  dockerBackend,
  inspectIsolation,
  sweepEvalCells,
  type IsolationReport,
} from "@prismshadow/rsi-eval-cell";
import fs, { mkdirSync } from "node:fs";
import path from "node:path";
import type { Hono } from "hono";
import { BenchmarkStore } from "./benchmarks/store.js";
import { AdapterClient } from "./client/adapter-client.js";
import type { SsrfPolicy } from "./client/ssrf.js";
import { resolveConfig, type RsiServerConfig, type RsiServerOptions } from "./config.js";
import { openRsiDatabase, type SqliteDatabase } from "./db.js";
import { ExperimentEngine, type ExperimentDrivers } from "./experiments/engine.js";
import { RunEventBus } from "./experiments/events.js";
import { loadExperimentDrivers } from "./experiments/drivers/loader.js";
import { createReferenceExperimentDrivers } from "./experiments/drivers/reference.js";
import { createExperimentModelClient } from "./experiments/model/client.js";
import { backfillExperimentSplits } from "./experiments/backfill.js";
import { recoverInterruptedRuns } from "./experiments/recovery.js";
import { createRsiApp } from "./http/app.js";
import {
  acquireServerLock,
  loadOrCreateAdminToken,
  releaseServerLock,
  updateServerLock,
} from "./lock.js";
import { ProofKeyStore } from "./proof/key-store.js";
import { loadOrCreateMasterKey } from "./service/crypto.js";
import { startRevisionGc, type GcRunResult, type RevisionGcHandle } from "./service/gc.js";
import { RsiIngestService } from "./service/ingest.js";
import { RsiBlobStore } from "./store/blob-store.js";
import { RsiRepo } from "./store/repo.js";

export interface StartRsiServerOptions extends RsiServerOptions {
  now?: () => Date;
  experimentDrivers?: Partial<ExperimentDrivers>;
  experimentEvalIsolation?: IsolationReport;
}

export interface RunningRsiServer {
  url: string;
  host: string;
  port: number;
  adminToken: string;
  dataDir: string;
  app: Hono;
  runGcNow: () => Promise<GcRunResult>;
  close: () => Promise<void>;
}

interface ListeningServer {
  listening: boolean;
  address(): string | { port: number } | null;
  close(callback?: (err?: Error) => void): void;
  closeAllConnections?: () => void;
  once(event: "error", listener: (err: Error) => void): void;
  once(event: "listening", listener: () => void): void;
  off(event: "error", listener: (err: Error) => void): void;
  off(event: "listening", listener: () => void): void;
}

function listen(server: ListeningServer): Promise<void> {
  if (server.listening) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const onError = (err: Error) => {
      server.off("listening", onListening);
      reject(err);
    };
    const onListening = () => {
      server.off("error", onError);
      resolve();
    };
    server.once("error", onError);
    server.once("listening", onListening);
  });
}

export async function startRsiServer(opts: StartRsiServerOptions = {}): Promise<RunningRsiServer> {
  const config = resolveConfig(opts);
  mkdirSync(config.dataDir, { recursive: true });
  mkdirSync(path.join(config.dataDir, "blobs"), { recursive: true });
  acquireServerLock(config.dataDir, { host: config.host, port: config.port });
  let db: SqliteDatabase | undefined;
  let http: ListeningServer | undefined;
  let gc: RevisionGcHandle | undefined;
  let eventBus: RunEventBus | undefined;
  let experiments: ExperimentEngine | undefined;
  try {
    db = openRsiDatabase(path.join(config.dataDir, "rsi.db"));
    const adminToken = loadOrCreateAdminToken(config.dataDir, config.adminToken);
    const masterKey = loadOrCreateMasterKey(config.dataDir, config.masterKey);
    const caCert =
      config.adapterCaCertPath !== undefined
        ? fs.readFileSync(config.adapterCaCertPath)
        : undefined;
    const ssrfPolicy: SsrfPolicy = {
      requireHttpsForRemote: config.requireHttpsForRemote,
      allowLoopback: config.allowLoopbackAdapter,
      allowedCidrs: config.allowedAdapterCidrs,
      allowedHosts: config.allowedAdapterHosts,
    };
    const now = opts.now ?? (() => new Date());
    const adapterClient = new AdapterClient({ masterKey, ssrfPolicy, caCert });
    const proofKeys = ProofKeyStore.loadOrCreate(config.dataDir, now);
    const benchmarks = new BenchmarkStore(config.dataDir);
    eventBus = new RunEventBus();
    const repo = new RsiRepo(db);
    const experimentDrivers =
      opts.experimentDrivers ??
      (config.experimentDriversModule !== undefined
        ? await loadExperimentDrivers(config.experimentDriversModule, {
            dataDir: config.dataDir,
            repo,
            benchmarks,
            adapterClient,
            proofKeys,
            now,
          })
        : createDefaultExperimentDrivers(
            config,
            { adapterClient, benchmarks },
            opts.experimentEvalIsolation,
          ));
    await backfillExperimentSplits(repo, benchmarks, now().toISOString());
    recoverInterruptedRuns(
      repo,
      now().toISOString(),
      "server_restarted",
      "Experiment run was interrupted because the server restarted while it was queued or running.",
    );
    experiments = new ExperimentEngine({
      repo,
      benchmarks,
      proofKeys,
      adapterClient,
      eventBus,
      now,
      drivers: experimentDrivers,
    });
    const ingest = new RsiIngestService({
      repo,
      blobs: new RsiBlobStore(config.dataDir),
      now,
    });
    const app = createRsiApp({
      repo,
      ingest,
      adminToken,
      dataDir: config.dataDir,
      masterKey,
      ssrfPolicy,
      adapterClient,
      proofKeys,
      benchmarks,
      eventBus,
      experiments,
      now,
    });
    gc = startRevisionGc({
      repo,
      ingest,
      now,
      ttlDays: config.gcTtlDays,
      intervalMs: config.gcIntervalMs,
    });
    http = serve({ fetch: app.fetch, hostname: config.host, port: config.port }) as ListeningServer;
    await listen(http);
    const bound = http.address();
    if (bound === null || typeof bound === "string") {
      throw new Error("rsi-server did not bind a TCP port");
    }
    if (bound.port !== config.port) updateServerLock(config.dataDir, { port: bound.port });
    const url = `http://${config.host}:${bound.port}`;
    let closed = false;
    const database = db;
    const server = http;
    const gcHandle = gc;
    const bus = eventBus;
    const expEngine = experiments;
    const close = async () => {
      if (closed) return;
      closed = true;
      gcHandle.stop();
      bus.closeAll();
      await expEngine.flushActiveRuns();
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
      try {
        database.close();
      } catch {
        // Already closed.
      }
      releaseServerLock(config.dataDir);
    };
    return {
      url,
      host: config.host,
      port: bound.port,
      adminToken,
      dataDir: config.dataDir,
      app,
      runGcNow: () => gcHandle.runOnce(),
      close,
    };
  } catch (err) {
    gc?.stop();
    eventBus?.closeAll();
    if (http !== undefined) {
      http.closeAllConnections?.();
      http.close();
    }
    try {
      db?.close();
    } catch {
      // Already closed.
    }
    releaseServerLock(config.dataDir);
    throw err;
  }
}

function createDefaultExperimentDrivers(
  config: RsiServerConfig,
  deps: { adapterClient: AdapterClient; benchmarks: BenchmarkStore },
  isolationOverride?: IsolationReport,
): Partial<ExperimentDrivers> | undefined {
  if (config.experimentModelUrl === undefined || config.experimentModel === undefined) {
    return undefined;
  }
  // A killed process may leave a cell (including its credential copy) behind.
  sweepEvalCells(config.dataDir);
  const image = config.experimentEvalImage;
  const isolation = isolationOverride ?? inspectIsolation({}, image);
  // The cell's only credential input is this auth copy; without it platform runs cannot succeed.
  const codexHomeSource =
    config.experimentEvalCodexHome !== undefined &&
    fs.existsSync(path.join(config.experimentEvalCodexHome, "auth.json"))
      ? config.experimentEvalCodexHome
      : undefined;
  return createReferenceExperimentDrivers({
    adapterClient: deps.adapterClient,
    benchmarks: deps.benchmarks,
    model: createExperimentModelClient({
      url: config.experimentModelUrl,
      model: config.experimentModel,
      ...(config.experimentModelApiKey !== undefined
        ? { apiKey: config.experimentModelApiKey }
        : {}),
      timeoutMs: config.experimentModelTimeoutMs,
    }),
    platformMirror: {
      stateDir: config.dataDir,
      backend: isolation.backend === "docker" ? dockerBackend(image) : null,
      ...(codexHomeSource !== undefined ? { codexHomeSource } : {}),
    },
  });
}
