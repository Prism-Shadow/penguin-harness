/**
 * Wires the Codex driver for `serve`: the hook manager (with a short-lived app-server for live
 * trust state), the evaluation runner over whichever isolation backend was probed, and the
 * driver itself. Both `bin.ts` and `server.ts` build the stack here so the CLI and the HTTP
 * surface cannot drift.
 */
import { CodexAppServerClient } from "./app-server.js";
import { CodexDriver } from "./driver.js";
import { createEvalRunner, type EvalRunner } from "./eval-runner.js";
import { dockerBackend, inspectIsolation, type IsolationReport } from "./eval.js";
import { createCodexHooks, shimHandlerCommand, type CodexHooks } from "./hooks.js";
import type { AdapterConfig } from "../../config.js";
import type { AdapterDatabase } from "../../db.js";

export interface CodexStack {
  driver: CodexDriver;
  hooks: CodexHooks;
  evalRunner: EvalRunner;
  isolation: IsolationReport;
}

export interface CodexStackOptions {
  /** This adapter's entry point, for the hook shim command. Defaults to `process.argv[1]`. */
  adapterPath?: string;
  isolation?: IsolationReport;
}

export function createCodexStack(
  config: AdapterConfig,
  db: AdapterDatabase,
  options: CodexStackOptions = {},
): CodexStack {
  const image = config.evalImage;
  const isolation = options.isolation ?? inspectIsolation({}, image);
  const hooks = createCodexHooks({
    db,
    sourceId: config.sourceId,
    stateDir: config.stateDir,
    codexHome: config.codexHome,
    buildHandler: (hookId) =>
      shimHandlerCommand({
        nodePath: process.execPath,
        adapterPath: options.adapterPath ?? process.argv[1] ?? "penguin-rsi-adapter",
        stateDir: config.stateDir,
        hookId,
        sourceId: config.sourceId,
      }),
    appServer: async () => {
      const client = new CodexAppServerClient({
        env: { ...process.env, CODEX_HOME: config.codexHome },
      });
      try {
        await client.initialize();
        return client;
      } catch {
        await client.close().catch(() => undefined);
        return null;
      }
    },
  });
  const evalRunner = createEvalRunner({
    db,
    sourceId: config.sourceId,
    stateDir: config.stateDir,
    // Bubblewrap is probed but not implemented in this PR; only Docker is an execution backend.
    backend: isolation.backend === "docker" ? dockerBackend(image) : null,
    codexHomeSource: config.codexHome,
  });
  const driver = new CodexDriver({
    config,
    db,
    hooks,
    evalRunner,
    evalAvailable: isolation.backend !== null,
  });
  return { driver, hooks, evalRunner, isolation };
}
