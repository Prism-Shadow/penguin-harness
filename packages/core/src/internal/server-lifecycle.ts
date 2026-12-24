/**
 * The exit code with which the server asks its supervisor to relaunch it: the process
 * contract between `penguin server|web`, which runs the service as a child process and
 * respawns it on exactly this code, and the server's `POST /api/version/restart`, which
 * exits with it after a graceful shutdown once a self-update has been installed — so the
 * relaunch runs the new release. Lives in core because both sides import core and neither
 * may import the other's internals. 75 is BSD's EX_TEMPFAIL ("try again"), clear of every
 * code the server otherwise exits with (0, 1, and 3 for "already running").
 */
export const SERVER_RESTART_EXIT_CODE = 75;

/** What the supervisor does when its child exits (pure; exported for unit tests). */
export function supervisorDecision(
  exit: { code: number | null; signal: NodeJS.Signals | null },
  stopping: boolean,
): { action: "respawn" } | { action: "exit"; code: number } {
  if (!stopping && exit.code === SERVER_RESTART_EXIT_CODE) return { action: "respawn" };
  return { action: "exit", code: exit.code ?? (exit.signal !== null ? 1 : 0) };
}

/**
 * Runs the service as a child process and keeps it running across restart requests (exit code 75).
 * Forwards SIGINT/SIGTERM on POSIX and mirrors the child's exit code on exit.
 */
export function superviseServer(
  start: (restarting: boolean) => import("node:child_process").ChildProcess,
): void {
  let stopping = false;
  let child: ReturnType<typeof start>;
  const spawnChild = (restarting: boolean): void => {
    child = start(restarting);
    child.on("exit", (code, signal) => {
      const decision = supervisorDecision({ code, signal }, stopping);
      if (decision.action === "respawn") {
        spawnChild(true);
        return;
      }
      process.exitCode = decision.code;
    });
  };
  if (process.platform !== "win32") {
    for (const signal of ["SIGINT", "SIGTERM"] as const) {
      process.on(signal, () => {
        stopping = true;
        child.kill(signal);
      });
    }
  }
  spawnChild(false);
}

/** The `abortCode` an AbortSignal's reason carries when a graceful server shutdown stopped the run. */
const SERVER_SHUTDOWN = "server_shutdown";

/**
 * The reason a host passes to `AbortController.abort` when it stops a run because the server
 * is shutting down (a restart, an update, a stop). It is a regular `AbortError` (anything
 * that checks the error's name still sees an abort) tagged so the engine can record the abort
 * as `server_shutdown` instead of a user's stop.
 */
export function serverShutdownAbortReason(): Error {
  return Object.assign(new DOMException("The server is shutting down", "AbortError"), {
    abortCode: SERVER_SHUTDOWN,
  });
}

/** Whether an abort reason (`AbortSignal.reason`) is a server shutdown's (see serverShutdownAbortReason). */
export function isServerShutdownAbort(reason: unknown): boolean {
  return (
    typeof reason === "object" &&
    reason !== null &&
    (reason as { abortCode?: unknown }).abortCode === SERVER_SHUTDOWN
  );
}

/**
 * The abort code a stopped run records: `server_shutdown` when the signal fired for a server
 * shutdown, otherwise the cause the caller saw (a user's stop, or the phase it came in).
 */
export function abortCodeOf<C extends string>(
  signal: AbortSignal | undefined,
  fallback: C,
): C | "server_shutdown" {
  return signal?.aborted && isServerShutdownAbort(signal.reason) ? SERVER_SHUTDOWN : fallback;
}
