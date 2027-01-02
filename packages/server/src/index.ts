/**
 * Server process entry point: thin bootstrapper with zero static business, HMR, or SQLite
 * imports. Validates the Node floor, loads `.env`, emits desktop `start-progress` from the
 * first step, claims root ownership and binds the listener via `bindServer`, installs early
 * signal handlers, and only then crosses the single lazy product boundary (`./boot.js`).
 *
 * Importing this module STARTS the server — the CLI runs a server in its own process by
 * `await import("@prismshadow/penguin-server")` and nothing else, so main() runs at module
 * scope rather than being exported.
 */
import type { ServerOptions as HttpsServerOptions } from "node:https";
import { enableCompileCache } from "node:module";
import { config as loadDotenv } from "dotenv";

try {
  enableCompileCache();
} catch {}
import { nodeFloorRefusal } from "@prismshadow/penguin-core/runtime-env";
import type { SysAuthorizer } from "@prismshadow/penguin-library-sys/bootstrap";
import { createFastUiResponder } from "./hmr/fast-ui.js";
import { resolveListenOptions } from "./hmr/listen-options.js";
import { bindServer, RootInUse, type BoundServer } from "./hmr/listener.js";
import { startProgress, type StartProgress } from "./start-progress.js";

/** Exit code for a Node below the floor (core's node-floor.ts): a plain failure. */
const EXIT_NODE_BELOW_FLOOR = 1;

/** Exit code for "another server already owns this data root" (see lock.ts). */
const EXIT_ALREADY_RUNNING = 3;

interface ShutdownBridge {
  setShutdown(fn: (signal: string, exitCode?: number) => Promise<void>): void;
  requestShutdown(signal: string, exitCode?: number): void;
  isShuttingDown(): boolean;
}

function enforceNodeFloor(): void {
  const refusal = nodeFloorRefusal();
  if (refusal === null) return;
  console.error(refusal);
  process.exit(EXIT_NODE_BELOW_FLOOR);
}

async function notifyParent(message: Record<string, unknown>): Promise<void> {
  if (typeof process.send !== "function") return;
  await new Promise<void>((resolve) => {
    try {
      process.send!(message, () => resolve());
    } catch {
      resolve();
    }
  });
  try {
    process.disconnect?.();
  } catch {
    // Ignore already-disconnected IPC channel.
  }
}

async function bindOrExit(
  listen: ReturnType<typeof resolveListenOptions> & {
    tls?: HttpsServerOptions;
    authorize?: SysAuthorizer;
  },
  progress: StartProgress,
): Promise<BoundServer> {
  try {
    progress.step("check-lock");
    return await bindServer({
      ...listen,
      fastUi: createFastUiResponder(listen.root),
      holdDuringBootMs: 5_000,
    });
  } catch (error) {
    progress.done();
    if (!(error instanceof RootInUse)) throw error;
    await notifyParent({ type: "already-running", owner: error.owner });
    console.error(error.message);
    if (error.owner !== null) {
      console.error(`Existing instance: http://localhost:${error.owner.port}/`);
    }
    process.exit(EXIT_ALREADY_RUNNING);
  }
}

/**
 * Installs early SIGINT/SIGTERM handlers once this process owns the listener and root lock,
 * before product code loads, so signals at any stage close sockets and release ownership.
 * Leaving `exitCode` undefined preserves any preset `process.exitCode` (e.g. SERVER_RESTART_EXIT_CODE).
 */
function installSignalShutdown(server: BoundServer, progress: StartProgress): ShutdownBridge {
  let shutdown = async (signal: string, exitCode?: number): Promise<void> => {
    progress.done();
    console.log(`Received ${signal}, shutting down…`);
    try {
      await server.close();
    } catch (err) {
      console.error(
        `[server] shutdown server close failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    process.exit(exitCode);
  };
  let shuttingDown = false;
  const requestShutdown = (signal: string, exitCode?: number) => {
    if (shuttingDown) return;
    shuttingDown = true;
    void shutdown(signal, exitCode);
  };
  process.on("SIGINT", () => requestShutdown("SIGINT"));
  process.on("SIGTERM", () => requestShutdown("SIGTERM"));
  return {
    setShutdown(fn) {
      shutdown = fn;
    },
    requestShutdown,
    isShuttingDown: () => shuttingDown,
  };
}

async function cleanupStartupFailure(
  server: BoundServer,
  progress: StartProgress,
  signals: ShutdownBridge,
): Promise<void> {
  progress.done();
  if (signals.isShuttingDown()) return;
  try {
    await server.close();
  } catch (closeErr) {
    console.error(
      `[server] cleanup after startup failure failed: ${closeErr instanceof Error ? closeErr.message : String(closeErr)}`,
    );
  }
}

async function readBootstrapOptions(): Promise<{
  tls?: HttpsServerOptions;
  authorize?: SysAuthorizer;
}> {
  if (!process.argv.slice(2).includes("--bootstrap-stdin")) {
    return {};
  }
  const { readSysBootstrapStdin, sysHttpsServerOptions, createSysAuthorizer } =
    await import("@prismshadow/penguin-library-sys/bootstrap");
  const bootstrap = await readSysBootstrapStdin();
  return {
    tls: sysHttpsServerOptions(bootstrap),
    authorize: createSysAuthorizer(bootstrap),
  };
}

async function main(): Promise<void> {
  enforceNodeFloor();
  loadDotenv({ quiet: true });

  const listen = resolveListenOptions();
  const bootstrap = await readBootstrapOptions();
  const progress = startProgress({ enabled: Boolean(process.env.PENGUIN_PORT_FILE?.trim()) });
  const server = await bindOrExit(
    bootstrap.tls !== undefined
      ? { ...listen, tls: bootstrap.tls, authorize: bootstrap.authorize }
      : listen,
    progress,
  );
  await notifyParent({ type: "bound", pid: process.pid, port: server.port, tls: server.tls });
  const signals = installSignalShutdown(server, progress);

  try {
    // Single lazy boundary: load the product graph only after root ownership and listener bind.
    const { bootProduct } = await import("./boot.js");
    await bootProduct(server, signals, progress);
  } catch (error) {
    await cleanupStartupFailure(server, progress, signals);
    throw error;
  }
}

await main();
