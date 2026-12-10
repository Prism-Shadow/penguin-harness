/**
 * Which server the app talks to: 「有就连、没有才起」 — connect to the server holding the data
 * root when there is one, start one when there is none. The app is an ordinary client either
 * way; nothing after this choice depends on who started the server.
 *
 * Two refinements, both from the design's 「数据根与实例互斥」:
 *
 * - **A stale process of this installation is replaced.** The lock holder's executable is inside
 *   this app's own installation but it reports a version other than the app's: it can only be a
 *   process that was running before an update replaced the files (a server launchd restarted
 *   ahead of the swap, say). Its code is the old one whatever its path says, so the app stops it
 *   and starts its own. Packaged runs only (an unpackaged shell has no installation to compare),
 *   and only on a positive reading — an unknown version or an unreadable process table connects.
 *   A server of any other installation (an npm install, a source checkout) is connected to
 *   whatever version it runs.
 * - **A departed server gets a grace period.** When a server the app did not start goes away,
 *   its lock may be coming back — `penguin web` restarting, a launchd KeepAlive job — and starting
 *   a second server would race it for the root. waitForServerLock waits for it first.
 *
 * Pure over injected ports: no Electron, no real clock.
 */
import { belongsToInstall } from "./process-table.js";
import type { InstallScope, ProcessInfo } from "./process-table.js";

/** The live lock of a data root, in the parts this module reads. */
export interface LockHolder {
  pid: number;
  port: number;
}

export type ServerChoice =
  | { kind: "connect"; lock: LockHolder }
  | { kind: "start" }
  /** A stale process of this installation holds the root: stop it, then start. */
  | { kind: "replace"; lock: LockHolder; command: string; version: string };

export interface ServerChoiceDeps {
  /** The data root's live lock, or null. */
  lock(): Promise<LockHolder | null>;
  /** This app's installation; null for an unpackaged run, which never replaces anything. */
  scope: InstallScope | null;
  /** The process table row for `pid`; null when it cannot be read. */
  processOf(pid: number): Promise<ProcessInfo | null>;
  /** The version the server at the lock reports (GET /api/version); null when it cannot be asked. */
  serverVersion(lock: LockHolder): Promise<string | null>;
  appVersion: string;
}

export async function chooseServer(deps: ServerChoiceDeps): Promise<ServerChoice> {
  const lock = await deps.lock();
  if (lock === null) return { kind: "start" };
  if (deps.scope === null) return { kind: "connect", lock };
  const proc = await deps.processOf(lock.pid).catch(() => null);
  if (proc === null || !belongsToInstall(proc, deps.scope)) return { kind: "connect", lock };
  const version = await deps.serverVersion(lock).catch(() => null);
  if (version === null || version === deps.appVersion) return { kind: "connect", lock };
  return { kind: "replace", lock, command: proc.command, version };
}

export interface LockWaitDeps {
  lock(): Promise<LockHolder | null>;
  now(): number;
  sleep(ms: number): Promise<void>;
}

/** The grace period for a departed server's lock to come back (the design's 10 seconds). */
export const SERVER_RETURN_GRACE_MS = 10_000;
const LOCK_POLL_MS = 500;

/**
 * Waits up to `graceMs` for the data root's lock to be live again, and answers it — or null when
 * the period ran out with nobody holding the root, which is the caller's cue to start a server.
 */
export async function waitForServerLock(
  deps: LockWaitDeps,
  graceMs: number = SERVER_RETURN_GRACE_MS,
): Promise<LockHolder | null> {
  const deadline = deps.now() + graceMs;
  for (;;) {
    const lock = await deps.lock();
    if (lock !== null) return lock;
    if (deps.now() >= deadline) return null;
    await deps.sleep(LOCK_POLL_MS);
  }
}

export interface StopHolderDeps {
  platform: NodeJS.Platform;
  /** Graceful stop through POST /api/desktop/shutdown; false when it could not be asked. */
  shutdownServer(lock: LockHolder): Promise<boolean>;
  signal(pid: number, sig: "SIGTERM" | "SIGKILL"): "sent" | "gone" | "denied";
  forceKill(pid: number): Promise<"sent" | "gone" | "denied">;
  alive(pid: number): boolean;
  now(): number;
  sleep(ms: number): Promise<void>;
  log(line: string): void;
}

const STOP_GRACE_MS = 6_000;
const KILL_WAIT_MS = 3_000;
const ALIVE_POLL_MS = 200;

async function exited(deps: StopHolderDeps, pid: number, withinMs: number): Promise<boolean> {
  const deadline = deps.now() + withinMs;
  for (;;) {
    if (!deps.alive(pid)) return true;
    if (deps.now() >= deadline) return false;
    await deps.sleep(ALIVE_POLL_MS);
  }
}

/**
 * Stops the process holding the root, graceful first: the shutdown endpoint, then SIGTERM
 * (Windows: `taskkill /T /F`, there being no graceful signal for a windowless process), then
 * SIGKILL. True once it is gone; false when it would not go, and the caller connects to it
 * rather than fight it.
 */
export async function stopLockHolder(deps: StopHolderDeps, lock: LockHolder): Promise<boolean> {
  const asked = await deps.shutdownServer(lock).catch(() => false);
  if (asked && (await exited(deps, lock.pid, STOP_GRACE_MS))) {
    deps.log(`[shell] stopped pid ${lock.pid} through the shutdown endpoint`);
    return true;
  }
  if (deps.platform === "win32") {
    if ((await deps.forceKill(lock.pid)) === "denied") return false;
    const gone = await exited(deps, lock.pid, KILL_WAIT_MS);
    if (gone) deps.log(`[shell] stopped pid ${lock.pid} with taskkill`);
    return gone;
  }
  for (const sig of ["SIGTERM", "SIGKILL"] as const) {
    const sent = deps.signal(lock.pid, sig);
    if (sent === "gone") return true;
    if (sent === "denied") return false;
    if (await exited(deps, lock.pid, sig === "SIGTERM" ? STOP_GRACE_MS : KILL_WAIT_MS)) {
      deps.log(`[shell] stopped pid ${lock.pid} with ${sig}`);
      return true;
    }
  }
  return false;
}
