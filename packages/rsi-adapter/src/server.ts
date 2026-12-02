/**
 * Start the adapter: open `state.db`, build the Penguin driver and the Skill engine, and listen.
 */
import { serve, type ServerType } from "@hono/node-server";
import type { Hono } from "hono";
import { resolveConfig, type AdapterOptions } from "./config.js";
import { openAdapterDatabase } from "./db.js";
import { PenguinDriver } from "./drivers/penguin/driver.js";
import { createAdapterApp } from "./http/app.js";
import { controlCredential } from "./http/gate.js";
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
  const driver = new PenguinDriver({
    penguinDataDir: config.penguinDataDir,
    sourceId: config.sourceId,
    projectId: config.projectId,
    agentId: config.agentId,
    harnessVersion: config.harnessVersion,
    visibility: config.visibility,
    serverUrl: config.penguinServerUrl,
    statusOverlay: config.statusOverlay,
  });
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
    return {
      url: `http://${config.host}:${listening.port}`,
      host: config.host,
      port: listening.port,
      app,
      close: async () => {
        await closeServer(listening.server);
        driver.close();
        db.close();
      },
    };
  } catch (error) {
    driver.close();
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
