import { buildApplication, buildRouteMap, ExitCode, run, type StricliProcess } from "@stricli/core";
import { docsCmd } from "./gen-docs/index.js";
import { buildCmd, type GenIfacesHost } from "./gen-ifaces/index.js";
import { UsageError, type PenguinKitContext } from "./kit-context.js";

export type { GenIfacesHost } from "./gen-ifaces/index.js";
export type { PenguinKitContext } from "./kit-context.js";

/** Immutable route tree for `penguin-kit` (alias: `pek`). */
export const penguinKitRoutes = buildRouteMap({
  routes: {
    build: buildCmd,
    docs: docsCmd,
  },
  docs: {
    brief: "PenguinHarness plugin & harness toolchain (alias: pek)",
  },
});

/** Immutable, stateless Stricli application — safe for concurrent runs and static reflection. */
export const penguinKitApp = buildApplication<PenguinKitContext>(penguinKitRoutes, {
  name: "penguin-kit",
  scanner: {
    caseStyle: "allow-kebab-for-camel",
  },
  determineExitCode: (err) => (err instanceof UsageError ? 2 : 1),
});

/** Run `penguin-kit` against `argv` with an injected `host` and `process` (defaults to global `process`). */
export async function runPenguinKit(
  argv: readonly string[],
  host: GenIfacesHost,
  proc: StricliProcess = process,
): Promise<void> {
  await run(penguinKitApp, argv, { process: proc, host });
  if (proc.exitCode === ExitCode.UnknownCommand || proc.exitCode === ExitCode.InvalidArgument) {
    proc.exitCode = 2;
  } else if (typeof proc.exitCode === "number" && proc.exitCode < 0) {
    proc.exitCode = 1;
  }
}
