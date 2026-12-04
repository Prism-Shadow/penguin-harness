/**
 * Start the adapter: open `state.db`, build the Penguin driver and the Skill engine, and listen.
 */
import { serve, type ServerType } from "@hono/node-server";
import type { Hono } from "hono";
import { resolveConfig, type AdapterOptions } from "./config.js";
import { openAdapterDatabase } from "./db.js";
import { PenguinDriver } from "./drivers/penguin/driver.js";
import { createCodexStack } from "./drivers/codex/setup.js";
import type { HarnessDriver } from "./drivers/types.js";
import { createAdapterApp } from "./http/app.js";
import { controlCredential } from "./http/gate.js";
import { startCaptureDeliveryLoop } from "./queue/daemon.js";
import { createSkillEngine } from "./skills/engine.js";

export interface StartedAdapter {
  url: string;
  host: string;
  port: number;
  app: Hono;
  close: () => Promise<void>;
}

export async function startRsiAdapter(options: AdapterOptions = {}): Promise<StartedAdapter> {
  const config = resolveConfig(options);
  const db = openAdapterDatabase(config.stateDir);
  let driver: HarnessDriver;
  if (config.driver === "codex") {
    const stack = createCodexStack(config, db);
    // A job this process never finished cannot resume; report it instead of leaving it running.
    stack.evalRunner.recover();
    driver = stack.driver;
  } else {
    driver = new PenguinDriver({
      penguinDataDir: config.penguinDataDir,
      sourceId: config.sourceId,
      projectId: config.projectId,
      agentId: config.agentId,
      harnessVersion: config.harnessVersion,
      visibility: config.visibility,
      serverUrl: config.penguinServerUrl,
      statusOverlay: config.statusOverlay,
    });
  }
  const closeDriver = (): void => {
    const closable = driver as HarnessDriver & { close?: () => void };
    closable.close?.();
  };
  const engine = createSkillEngine({
    db,
    sourceId: config.sourceId,
    harnessType: driver.harnessType,
    stateDir: config.stateDir,
    trustedProofKeys: config.trustedProofKeys,
    requireProofSignature: config.requireProofSignature,
  });
  const app = createAdapterApp({
    driver,
    engine,
    db,
    sourceId: config.sourceId,
    agentId: config.agentId,
    connectionModes: config.connectionModes,
    accessLevel: config.accessLevel,
    defaultVisibility: config.visibility,
    tokens: config.controlTokens.map((token) => controlCredential(token.token, token.scopes)),
  });
  try {
    await engine.reconcile();
    const listening = await listen(app, config.host, config.port);
    // Hook files wake the capture loop; the durable queue and delivery backoff own retries.
    const loop = startCaptureDeliveryLoop({
      queue: db.queue,
      driver,
      sourceId: config.sourceId,
      stateDir: config.stateDir,
      assignRevision: (sessionId, content, metadata) =>
        db.assignRevision(config.sourceId, sessionId, content, metadata),
      ...(config.rsiServerUrl !== undefined ? { serverUrl: config.rsiServerUrl } : {}),
      ...(config.ingestToken !== undefined ? { ingestToken: config.ingestToken } : {}),
      connection: {
        harness_type: driver.harnessType,
        ...(driver.harnessVersion !== undefined ? { harness_version: driver.harnessVersion } : {}),
        connection_modes: [...config.connectionModes],
        access_level: config.accessLevel,
        capabilities: driver.capabilities(),
        default_visibility: config.visibility,
      },
      onError: (err) => {
        console.error("[rsi-adapter] capture/delivery tick failed:", err);
      },
    });
    return {
      url: `http://${config.host}:${listening.port}`,
      host: config.host,
      port: listening.port,
      app,
      close: async () => {
        await loop.close();
        await closeServer(listening.server);
        closeDriver();
        db.close();
      },
    };
  } catch (error) {
    closeDriver();
    db.close();
    throw error;
  }
}

function listen(
  app: Hono,
  host: string,
  port: number,
): Promise<{ server: ServerType; port: number }> {
  return new Promise((resolve, reject) => {
    const httpServer = serve({ fetch: app.fetch, hostname: host, port }, (info) => {
      resolve({ server: httpServer, port: info.port });
    });
    httpServer.on("error", reject);
  });
}

function closeServer(server: ServerType): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}
