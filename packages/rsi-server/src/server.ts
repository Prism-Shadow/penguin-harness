import { serve } from "@hono/node-server";
import path from "node:path";
import { mkdirSync } from "node:fs";
import type { Hono } from "hono";
import { resolveConfig, type RsiServerOptions } from "./config.js";
import { openRsiDatabase, type SqliteDatabase } from "./db.js";
import { createRsiApp } from "./http/app.js";
import {
  acquireServerLock,
  loadOrCreateAdminToken,
  releaseServerLock,
  updateServerLock,
} from "./lock.js";
import { RsiIngestService } from "./service/ingest.js";
import { RsiBlobStore } from "./store/blob-store.js";
import { RsiRepo } from "./store/repo.js";

export interface StartRsiServerOptions extends RsiServerOptions {
  now?: () => Date;
}

export interface RunningRsiServer {
  url: string;
  host: string;
  port: number;
  adminToken: string;
  dataDir: string;
  app: Hono;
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
  acquireServerLock(config.dataDir, { host: config.host, port: config.port });
  let db: SqliteDatabase | undefined;
  let http: ListeningServer | undefined;
  try {
    db = openRsiDatabase(path.join(config.dataDir, "rsi.db"));
    const adminToken = loadOrCreateAdminToken(config.dataDir, config.adminToken);
    const now = opts.now ?? (() => new Date());
    const repo = new RsiRepo(db);
    const ingest = new RsiIngestService({
      repo,
      blobs: new RsiBlobStore(config.dataDir),
      now,
    });
    const app = createRsiApp({ repo, ingest, adminToken, now });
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
    const close = async () => {
      if (closed) return;
      closed = true;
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
      close,
    };
  } catch (err) {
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
