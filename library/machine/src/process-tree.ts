/**
 * Stopping a child process together with everything it started.
 *
 * On POSIX, a child spawned with `detached: true` leads a process group of its own (`-pid`),
 * and an attached child (such as `ssh` without `setsid`) receives `SIGTERM` directly so it can
 * run its own cleanup. On Windows there are neither POSIX signals nor process groups:
 * `child.kill()` calls `TerminateProcess` on that single PID, which ends `ssh.exe` without
 * letting it clean up nested `ProxyJump` (`ssh -W`) descendants — leaving orphan `ssh`,
 * `ssh-agent`, and `conhost` processes behind on every timeout or reconnect. `taskkill /T /F`
 * stops the whole tree instead, falling back to `child.kill()` only when `taskkill` itself
 * cannot run and the child is still alive.
 */
import { spawn, spawnSync } from "node:child_process";
import type { ChildProcess } from "node:child_process";

export interface StopTreeOptions {
  /** Signal sent on POSIX (ignored on Windows, where `taskkill /T /F` always hard-kills). */
  signal?: NodeJS.Signals;
  /** True when the child leads its own POSIX process group (`detached: true`). */
  group?: boolean;
  /** True inside a `process` `exit` handler, when asynchronous spawns can no longer run. */
  sync?: boolean;
}

const exitCleanups = new Set<() => void>();
let exitHooked = false;

function runExitCleanups(): void {
  for (const cleanup of exitCleanups) cleanup();
  exitCleanups.clear();
  exitHooked = false;
}

/**
 * Stops `child` and its descendants. Safe to call after `child` has already exited.
 */
export function stopProcessTree(child: ChildProcess, opts: StopTreeOptions = {}): void {
  const pid = child.pid;
  if (pid === undefined) return;
  const signal = opts.signal ?? "SIGTERM";

  if (process.platform !== "win32") {
    if (opts.group === true) {
      try {
        process.kill(-pid, signal);
      } catch {
        // The group has ended already.
      }
      return;
    }
    if (child.exitCode === null && child.signalCode === null) {
      child.kill(signal);
    }
    return;
  }

  const stillAlive = () => child.exitCode === null && child.signalCode === null;
  if (!stillAlive()) return;

  const args = ["/pid", String(pid), "/T", "/F"];
  if (opts.sync === true) {
    const done = spawnSync("taskkill", args, { stdio: "ignore", windowsHide: true });
    if ((done.error !== undefined || done.status !== 0) && stillAlive()) child.kill();
    return;
  }

  try {
    const killer = spawn("taskkill", args, { stdio: "ignore", windowsHide: true });
    killer.on("error", () => {
      if (stillAlive()) child.kill();
    });
    killer.on("exit", (code) => {
      if (code !== 0 && stillAlive()) child.kill();
    });
  } catch {
    if (stillAlive()) child.kill();
  }
}

/**
 * Registers `child`'s process tree to be stopped synchronously if this process exits before
 * `child` closes. Returns a disposer to call once `child` finishes or fails to start. Uses a
 * single `process` `exit` listener regardless of how many children are live at once.
 */
export function stopTreeOnExit(
  child: ChildProcess,
  opts: Omit<StopTreeOptions, "sync"> = {},
): () => void {
  const cleanup = () => stopProcessTree(child, { ...opts, sync: true });
  exitCleanups.add(cleanup);
  if (!exitHooked) {
    exitHooked = true;
    process.once("exit", runExitCleanups);
  }
  return () => {
    exitCleanups.delete(cleanup);
    if (exitCleanups.size === 0 && exitHooked) {
      exitHooked = false;
      process.off("exit", runExitCleanups);
    }
  };
}
