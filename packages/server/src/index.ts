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
import { config as loadDotenv } from "dotenv";
import { nodeFloorRefusal } from "@prismshadow/penguin-core/runtime-env";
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

async function bindOrExit(
  listen: ReturnType<typeof resolveListenOptions>,
  progress: StartProgress,
): Promise<BoundServer> {
  try {
    progress.step("check-lock");
    return await bindServer(listen);
  } catch (error) {
    progress.done();
    if (!(error instanceof RootInUse)) throw error;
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

/**
 * Ends this server, in order, once nobody reads its output: whoever started it and held the
 * other end of the pipe is gone, so nobody is left to stop it, and it would hold the data root
 * for good. A server meant to outlive its starter writes to a file, which never closes this way.
 *
 * Without a listener the second line written raises the error as an uncaught exception; the
 * handler for those (boot.ts) logs it, which raises the next one, and nothing else runs again.
 * Any other failed write, such as a full disk, costs only the line.
 */
function shutDownWithoutReader(signals: ShutdownBridge): void {
  for (const stream of [process.stdout, process.stderr]) {
    stream.on("error", (err: NodeJS.ErrnoException) => {
      // Windows also reports a closed pipe as EOF.
      if (err.code === "EPIPE" || err.code === "EOF") signals.requestShutdown("closed output", 1);
    });
  }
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

async function main(): Promise<void> {
  enforceNodeFloor();
  loadDotenv({ quiet: true });

  const listen = resolveListenOptions();
  const progress = startProgress({ enabled: Boolean(process.env.PENGUIN_PORT_FILE?.trim()) });
  const server = await bindOrExit(listen, progress);
  const signals = installSignalShutdown(server, progress);
  shutDownWithoutReader(signals);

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
