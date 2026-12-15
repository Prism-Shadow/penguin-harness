/**
 * Root-level server instance lock (`<root>/server.lock`).
 *
 * web.db is single-process / single-writer (see db/database.ts), and two servers on one
 * data root would also double-run the schedule scheduler — so a data root admits one
 * server at a time. The lock records {pid, port, startedAt}.
 *
 * Published as `@prismshadow/penguin-server/lock` (side-effect-free) so the CLI and the
 * desktop shell can pre-check a root without importing the package entry, which starts
 * listening. The public CLI reader (`isServerLockAlive` / `liveServerLock`) lives in
 * `@prismshadow/penguin-library-cli/server-lock` and is re-exported unchanged beside the
 * writer. Exclusive root ownership (`activeRootLock` / `claimServerLock`) protects the
 * root independently of the owner's local bind address and concurrent startup races.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  isServerLockAlive,
  readServerLock,
  serverLockPath,
  type ServerLock,
} from "@prismshadow/penguin-library-cli/server-lock";

export {
  isServerLockAlive,
  liveServerLock,
  parseServerLock,
  readServerLock,
  serverLockPath,
  type ServerLock,
} from "@prismshadow/penguin-library-cli/server-lock";

const CLAIM_MALFORMED_GRACE_MS = 200;
const CLAIM_RETRY_MS = 25;
const CLAIM_MAX_ATTEMPTS = 80;
const SYNC_RELEASE_MAX_ATTEMPTS = 25;
const SYNC_RELEASE_RETRY_MS = 10;

/** Active locks claimed by this process via `claimServerLock`, keyed by canonical root path. */
const activeLocalOwners = new Map<string, ServerLock>();

function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    // EPERM = the process exists but belongs to another user — still alive.
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

function rootKey(root: string): string {
  try {
    return fs.realpathSync(root);
  } catch {
    return path.resolve(root);
  }
}

function matchesOwner(lock: ServerLock, expected?: ServerLock): boolean {
  return expected !== undefined
    ? lock.pid === expected.pid &&
        lock.port === expected.port &&
        lock.startedAt === expected.startedAt
    : lock.pid === process.pid;
}

function rememberLocalOwner(root: string, lock: ServerLock): void {
  if (lock.pid === process.pid) {
    activeLocalOwners.set(rootKey(root), lock);
  }
}

function forgetLocalOwner(root: string, expected?: ServerLock): void {
  const key = rootKey(root);
  const current = activeLocalOwners.get(key);
  if (current !== undefined && matchesOwner(current, expected)) {
    activeLocalOwners.delete(key);
  }
}

function uniqueTmpPath(target: string): string {
  return `${target}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`;
}

function claimPath(root: string): string {
  return `${serverLockPath(root)}.claim`;
}

function newClaimBody(): string {
  return `${process.pid}:${crypto.randomBytes(4).toString("hex")}\n`;
}

function parseClaimPid(raw: string): number | null {
  const match = /^([1-9]\d*)(?::[0-9a-f]+)?$/.exec(raw.trim());
  if (!match) return null;
  const pid = Number(match[1]);
  return Number.isSafeInteger(pid) && pid > 0 ? pid : null;
}

/**
 * Reclaims an abandoned `.claim` sentinel only when its holder is provably dead (or the sentinel
 * remained empty/malformed past the brief write grace window). Never evicts a live PID by age.
 */
function clearStaleClaim(claim: string): void {
  try {
    const stat = fs.statSync(claim);
    const raw = fs.readFileSync(claim, "utf8");
    const pid = parseClaimPid(raw);
    const stale =
      pid !== null ? !pidAlive(pid) : Date.now() - stat.mtimeMs > CLAIM_MALFORMED_GRACE_MS;
    if (!stale) return;
    if (fs.readFileSync(claim, "utf8") === raw) {
      fs.rmSync(claim, { force: true });
    }
  } catch {
    // Claim disappeared concurrently; next attempt will acquire it.
  }
}

function tryAcquireClaim(claim: string, body: string): boolean {
  try {
    fs.writeFileSync(claim, body, { flag: "wx" });
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw err;
  }
}

function releaseClaim(claim: string, body: string): void {
  try {
    if (fs.readFileSync(claim, "utf8") === body) {
      fs.rmSync(claim, { force: true });
    }
  } catch {
    // Best-effort fenced cleanup of our own claim sentinel.
  }
}

function resolveRootLockSync(
  root: string,
): { resolved: true; owner: ServerLock | null } | { resolved: false; lock: ServerLock } {
  const lock = readServerLock(root);
  if (!lock) {
    activeLocalOwners.delete(rootKey(root));
    return { resolved: true, owner: null };
  }
  if (!pidAlive(lock.pid)) return { resolved: true, owner: null };
  if (lock.pid !== process.pid) return { resolved: true, owner: lock };
  const local = activeLocalOwners.get(rootKey(root));
  if (local !== undefined && matchesOwner(lock, local)) return { resolved: true, owner: lock };
  return { resolved: false, lock };
}

/**
 * Ownership liveness check used by exclusive root locking (`activeRootLock`, `claimServerLock`).
 *
 * Protects the data root independently of whichever local interface the owner bound (e.g.
 * `127.0.0.2`, `127.0.0.1`, `::1`, or wildcard) without chasing host lists or probing
 * arbitrary network endpoints:
 * - Dead PID -> stale and reclaimable.
 * - Live foreign PID (`lock.pid !== process.pid`) -> active owner. Trade-off: if an earlier
 *   server crashed without releasing `server.lock` and the OS later recycled its exact PID to
 *   an unrelated live process, automatic stale recovery will not override the lock while that
 *   recycled PID stays alive.
 * - Same process (`lock.pid === process.pid`) -> active when held in `activeLocalOwners`;
 *   otherwise falls back to `isServerLockAlive` so directly seeded stale locks still recover.
 */
async function readActiveRootLock(root: string): Promise<ServerLock | null> {
  const sync = resolveRootLockSync(root);
  if (sync.resolved) return sync.owner;
  return (await isServerLockAlive(sync.lock)) ? sync.lock : null;
}

/** Exclusive root pre-check: returns the active lock owning `root`, or null if absent/stale. */
export async function activeRootLock(root: string): Promise<ServerLock | null> {
  return readActiveRootLock(root);
}

/** Writes the lock atomically (unique tmp + rename; the parent directory must already exist). */
export function acquireServerLock(root: string, lock: ServerLock): void {
  const target = serverLockPath(root);
  const tmp = uniqueTmpPath(target);
  try {
    fs.writeFileSync(tmp, JSON.stringify(lock) + "\n");
    fs.renameSync(tmp, target);
  } catch (err) {
    fs.rmSync(tmp, { force: true });
    throw err;
  }
}

/**
 * Atomically claims `<root>/server.lock` for `lock` without clobbering a live owner or
 * exposing a partially written lock file. Every claim and release serializes through `.claim`
 * so no contender can bypass an in-progress claim or release. Returns `null` when claimed, or
 * the existing live owner's {@link ServerLock} when busy.
 */
export async function claimServerLock(root: string, lock: ServerLock): Promise<ServerLock | null> {
  const target = serverLockPath(root);
  const claim = claimPath(root);
  const claimBody = newClaimBody();

  for (let attempt = 0; attempt < CLAIM_MAX_ATTEMPTS; attempt += 1) {
    if (!tryAcquireClaim(claim, claimBody)) {
      clearStaleClaim(claim);
      await new Promise((resolve) => setTimeout(resolve, CLAIM_RETRY_MS));
      continue;
    }
    try {
      const sync = resolveRootLockSync(root);
      const live = sync.resolved
        ? sync.owner
        : (await isServerLockAlive(sync.lock))
          ? sync.lock
          : null;
      if (live !== null) return live;
      acquireServerLock(root, lock);
      rememberLocalOwner(root, lock);
      return null;
    } finally {
      releaseClaim(claim, claimBody);
    }
  }

  const live = await activeRootLock(root);
  if (live !== null) return live;
  throw new Error(`Could not claim server lock at ${target}: contention timeout`);
}

/**
 * Removes the lock if it still belongs to this owner (best-effort; never throws on shutdown paths).
 * Serializes with `.claim` when possible so an earlier instance can never unlink a successor's lock.
 */
export function releaseServerLock(root: string, expected?: ServerLock): void {
  const claim = claimPath(root);
  const claimBody = newClaimBody();
  const waitBuf = new Int32Array(new SharedArrayBuffer(4));
  try {
    for (let attempt = 0; attempt < SYNC_RELEASE_MAX_ATTEMPTS; attempt += 1) {
      if (!tryAcquireClaim(claim, claimBody)) {
        clearStaleClaim(claim);
        Atomics.wait(waitBuf, 0, 0, SYNC_RELEASE_RETRY_MS);
        continue;
      }
      try {
        const lock = readServerLock(root);
        if (lock !== null && matchesOwner(lock, expected)) {
          fs.rmSync(serverLockPath(root), { force: true });
        }
        forgetLocalOwner(root, expected);
        return;
      } finally {
        releaseClaim(claim, claimBody);
      }
    }
  } catch {
    // Best-effort: a stale leftover is overwritten by the next server anyway.
  } finally {
    forgetLocalOwner(root, expected);
  }
}
