import { resolveConfig, type AdapterOptions } from "./config.js";
import { openAdapterDatabase } from "./db.js";
import { PenguinDriver } from "./drivers/penguin/driver.js";
import { acquireAdapterLock } from "./lock.js";
import { pushAllSessions } from "./push/client.js";
import { startRsiAdapter } from "./server.js";

const USAGE = `penguin-rsi-adapter <serve|push-once|status> [options]

Options:
  --host         Listen address (default 127.0.0.1)
  --port         Listen port (default 7374)
  --state-dir    Adapter state directory
  --data-dir     Penguin data directory
  --project      Penguin project id (default default_project)
  --agent        Bound agent id
  --source-id    Stable source id
  --server-url   RSI server base URL
  --penguin-url  Penguin server base URL for the status overlay
`;

async function main(): Promise<void> {
  const { command, flags } = parseArgs(process.argv.slice(2));
  if (command === "serve") {
    await serve(flags);
    return;
  }
  if (command === "push-once") {
    await pushOnce(flags);
    return;
  }
  if (command === "status") {
    await status(flags);
    return;
  }
  process.stderr.write(USAGE);
  process.exitCode = 1;
}

async function serve(flags: Flags): Promise<void> {
  const options = optionsFrom(flags);
  const config = resolveConfig(options);
  const release = acquireAdapterLock(config.stateDir);
  try {
    const started = await startRsiAdapter(options);
    process.stdout.write(`${started.url}\n`);
    await new Promise<void>((resolve) => {
      const stop = (): void => {
        process.off("SIGINT", stop);
        process.off("SIGTERM", stop);
        void started.close().then(() => {
          release();
          resolve();
        });
      };
      process.on("SIGINT", stop);
      process.on("SIGTERM", stop);
    });
  } catch (error) {
    release();
    throw error;
  }
}

async function pushOnce(flags: Flags): Promise<void> {
  const config = resolveConfig(optionsFrom(flags));
  if (config.rsiServerUrl === undefined || config.ingestToken === undefined) {
    throw new Error("push-once needs RSI_SERVER_URL and RSI_INGEST_TOKEN.");
  }
  const db = openAdapterDatabase(config.stateDir);
  const driver = new PenguinDriver({
    penguinDataDir: config.penguinDataDir,
    sourceId: config.sourceId,
    projectId: config.projectId,
    agentId: config.agentId,
    visibility: config.visibility,
    serverUrl: config.penguinServerUrl,
    statusOverlay: config.statusOverlay,
  });
  try {
    const results = await pushAllSessions({
      serverUrl: config.rsiServerUrl,
      ingestToken: config.ingestToken,
      driver,
      assignRevision: (sessionId, content, metadata) =>
        db.assignRevision(config.sourceId, sessionId, content, metadata),
      connection: {
        harness_type: driver.harnessType,
        ...(driver.harnessVersion !== undefined ? { harness_version: driver.harnessVersion } : {}),
        connection_modes: [...config.connectionModes],
        access_level: config.accessLevel,
        capabilities: driver.capabilities(),
        default_visibility: config.visibility,
      },
    });
    process.stdout.write(`${JSON.stringify(results)}\n`);
  } finally {
    driver.close();
    db.close();
  }
}

async function status(flags: Flags): Promise<void> {
  const config = resolveConfig(optionsFrom(flags));
  const base = `http://${config.host}:${config.port}`;
  let healthy = false;
  try {
    const response = await fetch(`${base}/healthz`, { signal: AbortSignal.timeout(500) });
    healthy = response.ok;
  } catch {
    healthy = false;
  }
  process.stdout.write(
    `${JSON.stringify({
      service: "rsi-adapter",
      url: base,
      state_dir: config.stateDir,
      data_dir: config.penguinDataDir,
      healthy,
    })}\n`,
  );
}

type Flags = Record<string, string>;

function optionsFrom(flags: Flags): AdapterOptions {
  const port = flags.port === undefined ? undefined : readPort(flags.port);
  return {
    ...(flags.host !== undefined ? { host: flags.host } : {}),
    ...(port !== undefined ? { port } : {}),
    ...(flags["state-dir"] !== undefined ? { stateDir: flags["state-dir"] } : {}),
    ...(flags["data-dir"] !== undefined ? { penguinDataDir: flags["data-dir"] } : {}),
    ...(flags.project !== undefined ? { projectId: flags.project } : {}),
    ...(flags.agent !== undefined ? { agentId: flags.agent } : {}),
    ...(flags["source-id"] !== undefined ? { sourceId: flags["source-id"] } : {}),
    ...(flags["server-url"] !== undefined ? { rsiServerUrl: flags["server-url"] } : {}),
    ...(flags["penguin-url"] !== undefined ? { penguinServerUrl: flags["penguin-url"] } : {}),
  };
}

function readPort(value: string): number {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`--port must be an integer from 0 to 65535, got ${value}.`);
  }
  return port;
}

function parseArgs(argv: string[]): { command: string; flags: Flags } {
  const [command = "serve", ...rest] = argv;
  const flags: Flags = {};
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i]!;
    if (!arg.startsWith("--")) continue;
    const key = arg.slice(2);
    const next = rest[i + 1];
    if (next === undefined || next.startsWith("--")) {
      flags[key] = "true";
      continue;
    }
    flags[key] = next;
    i += 1;
  }
  return { command, flags };
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
});
