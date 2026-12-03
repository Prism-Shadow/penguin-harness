import { existsSync } from "node:fs";
import path from "node:path";
import { RsiError } from "@prismshadow/rsi-protocol";
import {
  parseStrictBoolean,
  parseTrustedProofKeysJson,
  resolveConfig,
  type AdapterConfig,
  type AdapterDriverKind,
  type AdapterOptions,
} from "./config.js";
import { openAdapterDatabase, type AdapterDatabase } from "./db.js";
import { PenguinDriver } from "./drivers/penguin/driver.js";
import { createCodexStack } from "./drivers/codex/setup.js";
import { runHookShim } from "./drivers/codex/shim.js";
import { acquireAdapterLock } from "./lock.js";
import { pushAllSessions } from "./push/client.js";
import { ingestSpoolFiles } from "./queue/spool.js";
import { startRsiAdapter } from "./server.js";

const USAGE = `penguin-rsi-adapter <serve|push-once|status|hook|spool-once|install-hooks|uninstall-hooks> [options]

Options:
  --driver                   Harness driver (penguin|codex, default penguin)
  --profile                  Profile subdirectory for state isolation
  --codex-home               Codex CLI home directory (default ~/.codex)
  --eval-image               Isolated eval cell image (default: the built-in cell image)
  --host                     Listen address (default 127.0.0.1)
  --port                     Listen port (default 7374)
  --state-dir                Adapter state directory
  --data-dir                 Penguin data directory
  --project                  Penguin project id (default default_project)
  --agent                    Bound agent id
  --source-id                Stable source id
  --server-url               RSI server base URL
  --penguin-url              Penguin server base URL for the status overlay
  --trusted-proof-keys       JSON map or {"keys":[...]} of trusted Ed25519 proof keys
  --trusted-proof-keys-file  Path to JSON file of trusted Ed25519 proof keys
  --require-proof-signature  Require Ed25519 proof signature (true|false)
  --hook-id                  Hook id for "hook"; a single target for install/uninstall
  --event                    Event for a single-hook install (Stop|SessionEnd)
  --dry-run                  install-hooks: report the change without writing
  --purge-buffer             uninstall-hooks: drop that hook's unconsumed notifications
`;

/** The hook pair every install targets unless one id is named. */
const DEFAULT_HOOKS = [
  { id: "stop", event: "Stop" as const },
  { id: "session-end", event: "SessionEnd" as const },
];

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
  if (command === "hook") {
    await hook(flags);
    return;
  }
  if (command === "spool-once") {
    await spoolOnce(flags);
    return;
  }
  if (command === "install-hooks") {
    await installHooks(flags);
    return;
  }
  if (command === "uninstall-hooks") {
    await uninstallHooks(flags);
    return;
  }
  process.stderr.write(USAGE);
  process.exitCode = 1;
}

/** One id with `--hook-id`, else the default Stop + SessionEnd pair. */
function hookTargets(flags: Flags): { id: string; event: "Stop" | "SessionEnd" }[] {
  const hookId = flags["hook-id"];
  if (hookId === undefined || hookId === "") return DEFAULT_HOOKS;
  const event = flags.event ?? (hookId === "session-end" ? "SessionEnd" : "Stop");
  return [{ id: hookId, event: event as "Stop" | "SessionEnd" }];
}

/** The hook manager for the CLI; no isolation probe, because the CLI never runs a cell. */
function codexHooksFor(config: AdapterConfig, db: AdapterDatabase) {
  return createCodexStack(config, db, {
    adapterPath: process.argv[1] ?? "penguin-rsi-adapter",
    isolation: { docker: false, bubblewrap: false, backend: null },
  }).hooks;
}

async function installHooks(flags: Flags): Promise<void> {
  const config = resolveConfig(optionsFrom(flags));
  const release = acquireAdapterLock(config.stateDir);
  try {
    const db = openAdapterDatabase(config.stateDir);
    try {
      const hooks = codexHooksFor(config, db);
      const results = [];
      for (const target of hookTargets(flags)) {
        results.push(
          await hooks.install({
            hook_id: target.id,
            event: target.event,
            delivery: { mode: "local_buffer" },
            ...(flags["dry-run"] === "true" ? { dry_run: true } : {}),
          }),
        );
      }
      process.stdout.write(`${JSON.stringify(results)}\n`);
    } finally {
      db.close();
    }
  } finally {
    release();
  }
}

async function uninstallHooks(flags: Flags): Promise<void> {
  const config = resolveConfig(optionsFrom(flags));
  const release = acquireAdapterLock(config.stateDir);
  try {
    const db = openAdapterDatabase(config.stateDir);
    try {
      const hooks = codexHooksFor(config, db);
      const purge = flags["purge-buffer"] === "true";
      const results = [];
      for (const target of hookTargets(flags)) {
        try {
          results.push(await hooks.remove(target.id, purge));
        } catch (error) {
          // A default pair uninstall tolerates the id that was never installed.
          if (error instanceof RsiError && error.code === "hook_not_found") {
            results.push({ hook_id: target.id, removed: false, purged_count: 0 });
          } else {
            throw error;
          }
        }
      }
      process.stdout.write(`${JSON.stringify(results)}\n`);
    } finally {
      db.close();
    }
  } finally {
    release();
  }
}

/**
 * The hook shim. It always exits 0: a broken hook must never interrupt the user's turn, and the
 * rollout watcher is the source of truth when a wake-up is lost.
 */
async function hook(flags: Flags): Promise<void> {
  const hookId = flags["hook-id"];
  if (hookId === undefined || hookId === "") {
    process.stderr.write("hook needs --hook-id.\n");
    return;
  }
  const config = resolveConfig(optionsFrom(flags));
  const result = await runHookShim({
    hookId,
    sourceId: config.sourceId,
    stateDir: config.stateDir,
    stdin: process.stdin,
  });
  if (result.dropped !== null) {
    process.stderr.write(
      `hook event dropped: ${result.dropped}${result.detail ? ` (${result.detail})` : ""}\n`,
    );
  }
}

async function spoolOnce(flags: Flags): Promise<void> {
  const config = resolveConfig(optionsFrom(flags));
  const release = acquireAdapterLock(config.stateDir);
  try {
    const db = openAdapterDatabase(config.stateDir);
    try {
      process.stdout.write(
        `${JSON.stringify(ingestSpoolFiles({ queue: db.queue, sourceId: config.sourceId, stateDir: config.stateDir }))}\n`,
      );
    } finally {
      db.close();
    }
  } finally {
    release();
  }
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
  const release = acquireAdapterLock(config.stateDir);
  try {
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
          ...(driver.harnessVersion !== undefined
            ? { harness_version: driver.harnessVersion }
            : {}),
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
  } finally {
    release();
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
  let queue: Record<string, unknown> | undefined;
  if (existsSync(path.join(config.stateDir, "state.db"))) {
    const db = openAdapterDatabase(config.stateDir);
    try {
      const usage = db.queue.queueUsage(config.sourceId);
      const sourceState = db.queue.getSourceState(config.sourceId);
      queue = {
        pending_revisions: usage.pendingRevisions,
        total_bytes: usage.totalBytes,
        oldest_unacked_at: usage.oldestUnackedAt,
        paused_reason: sourceState?.pausedReason ?? null,
        quota_halted_at: sourceState?.quotaHaltedAt ?? null,
        loss_intervals: sourceState?.lossIntervals ?? [],
      };
    } finally {
      db.close();
    }
  }
  process.stdout.write(
    `${JSON.stringify({
      service: "rsi-adapter",
      driver: config.driver,
      ...(config.profile !== undefined ? { profile: config.profile } : {}),
      source_id: config.sourceId,
      url: base,
      state_dir: config.stateDir,
      data_dir: config.driver === "codex" ? config.codexHome : config.penguinDataDir,
      healthy,
      ...(queue !== undefined ? { queue } : {}),
    })}\n`,
  );
}

type Flags = Record<string, string>;

function optionsFrom(flags: Flags): AdapterOptions {
  const port = flags.port === undefined ? undefined : readPort(flags.port);
  const trustedProofKeys =
    flags["trusted-proof-keys"] === undefined
      ? undefined
      : parseTrustedProofKeysJson(flags["trusted-proof-keys"], "--trusted-proof-keys");
  const requireProofSignature =
    flags["require-proof-signature"] === undefined
      ? undefined
      : parseStrictBoolean(flags["require-proof-signature"], "--require-proof-signature");
  return {
    ...(flags.driver !== undefined ? { driver: flags.driver as AdapterDriverKind } : {}),
    ...(flags.profile !== undefined ? { profile: flags.profile } : {}),
    ...(flags["codex-home"] !== undefined ? { codexHome: flags["codex-home"] } : {}),
    ...(flags["eval-image"] !== undefined ? { evalImage: flags["eval-image"] } : {}),
    ...(flags.host !== undefined ? { host: flags.host } : {}),
    ...(port !== undefined ? { port } : {}),
    ...(flags["state-dir"] !== undefined ? { stateDir: flags["state-dir"] } : {}),
    ...(flags["data-dir"] !== undefined ? { penguinDataDir: flags["data-dir"] } : {}),
    ...(flags.project !== undefined ? { projectId: flags.project } : {}),
    ...(flags.agent !== undefined ? { agentId: flags.agent } : {}),
    ...(flags["source-id"] !== undefined ? { sourceId: flags["source-id"] } : {}),
    ...(flags["server-url"] !== undefined ? { rsiServerUrl: flags["server-url"] } : {}),
    ...(flags["penguin-url"] !== undefined ? { penguinServerUrl: flags["penguin-url"] } : {}),
    ...(trustedProofKeys !== undefined ? { trustedProofKeys } : {}),
    ...(flags["trusted-proof-keys-file"] !== undefined
      ? { trustedProofKeysFile: flags["trusted-proof-keys-file"] }
      : {}),
    ...(requireProofSignature !== undefined ? { requireProofSignature } : {}),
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
