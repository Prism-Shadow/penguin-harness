/**
 * Server process entry point: thin L0 bootstrapper with zero static business or SQLite
 * imports. Validates the Node floor, loads `.env`, emits desktop `start-progress` from the
 * first step, binds the listener and root lock via `startL0`, installs early signal
 * handlers, and only then crosses the single lazy product boundary (`./boot.js`).
 *
 * Importing this module STARTS the server — the CLI runs a server in its own process by
 * `await import("@prismshadow/penguin-server")` and nothing else, so main() runs at module
 * scope rather than being exported.
 */
import { config as loadDotenv } from "dotenv";
import { nodeFloorRefusal } from "@prismshadow/penguin-core/runtime-env";
import { resolveListenOptions } from "./hmr/listen-options.js";
import { startL0, RootInUse, type L0 } from "./l0.js";
import { startProgress } from "./start-progress.js";

/** Exit code for a Node below the floor (core's node-floor.ts): a plain failure. */
const EXIT_NODE_BELOW_FLOOR = 1;

/** Exit code for "another server already owns this data root" (see lock.ts). */
const EXIT_ALREADY_RUNNING = 3;

async function main(): Promise<void> {
  const refusal = nodeFloorRefusal();
  if (refusal !== null) {
    console.error(refusal);
    process.exit(EXIT_NODE_BELOW_FLOOR);
  }
  loadDotenv({ quiet: true });

  const listen = resolveListenOptions();
  const progress = startProgress({ enabled: Boolean(process.env.PENGUIN_PORT_FILE?.trim()) });

  let runtime: L0;
  try {
    progress.step("check-lock");
    runtime = await startL0(listen);
  } catch (error) {
    progress.done();
    if (!(error instanceof RootInUse)) throw error;
    console.error(error.message);
    console.error(`Existing instance: http://localhost:${error.owner.port}/`);
    process.exit(EXIT_ALREADY_RUNNING);
  }

  // Early signal handlers are registered immediately once L0 owns the listener and root lock,
  // before product code loads, so SIGINT/SIGTERM at any stage closes sockets and releases the
  // lock. Leaving `exitCode` undefined preserves any preset `process.exitCode` (e.g.
  // SERVER_RESTART_EXIT_CODE from services/process-restart.ts).
  let shutdown: (signal: string, exitCode?: number) => Promise<void> = async (signal, exitCode) => {
    progress.done();
    console.log(`Received ${signal}, shutting down…`);
    try {
      await runtime.close();
    } catch (err) {
      console.error(
        `[server] shutdown l0 close failed: ${err instanceof Error ? err.message : String(err)}`,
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

  try {
    // Single lazy boundary: load the product graph only after L0 owns the listener and root lock.
    const { bootProduct } = await import("./boot.js");
    await bootProduct(
      runtime,
      {
        setShutdown(fn) {
          shutdown = fn;
        },
        requestShutdown,
        isShuttingDown: () => shuttingDown,
      },
      { progress },
    );
  } catch (error) {
    progress.done();
    if (!shuttingDown) {
      try {
        await runtime.close();
      } catch (closeErr) {
        console.error(
          `[server] cleanup after startup failure failed: ${closeErr instanceof Error ? closeErr.message : String(closeErr)}`,
        );
      }
    }
    throw error;
  }
}

await main();
