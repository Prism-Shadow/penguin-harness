/**
 * Root ownership via a lifetime OS file lock on `<root>/server.owner` (never renamed/unlinked)
 * and JSON discovery metadata on `<root>/server.lock`. Published as `@prismshadow/penguin-server/lock`;
 * `fs-native-extensions` is required lazily only for OS lock operations.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { setImmediate } from "node:timers/promises";
import {
  liveServerLock,
  readServerLock,
  serverLockPath,
  type ServerLock,
} from "@prismshadow/penguin-library-cli/server-lock";

export * from "@prismshadow/penguin-library-cli/server-lock";

const require = createRequire(import.meta.url);
const ownerPath = (root: string) => path.join(root, "server.owner");
const nativeLocks = () => require("fs-native-extensions") as typeof import("fs-native-extensions");

export interface RootOwner {
  publish(lock: ServerLock): void;
  release(): void;
}

export type AcquireRootResult =
  { ok: true; owner: RootOwner } | { ok: false; existing: ServerLock | null };

function closeQuietly(fd: number): void {
  try {
    fs.closeSync(fd);
  } catch {}
}

/**
 * A launcher may have no reachable address even while the server owns the root. Probe
 * the existing file read-only and release the shared lock before returning. Never
 * create or clean up discovery metadata here. Only the server can claim ownership.
 */
export function isRootOwned(root: string): boolean {
  let fd: number;
  try {
    fd = fs.openSync(ownerPath(root), "r");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
  try {
    return !nativeLocks().tryLock(fd, { shared: true });
  } finally {
    closeQuietly(fd);
  }
}

/** Acquires exclusive OS ownership on `<root>/server.owner` with a pre-0.3.0 legacy check. */
export async function acquireRootOwner(root: string): Promise<AcquireRootResult> {
  fs.mkdirSync(root, { recursive: true });
  const fd = fs.openSync(ownerPath(root), "a+");
  let held = false;
  try {
    const { tryLock, unlock } = nativeLocks();
    if (!tryLock(fd)) {
      // A concurrent CLI probe holds a shared lock only until it closes its descriptor.
      // Yield once for that reader. An actual owner excludes readers too, so never wait for it.
      if (!tryLock(fd, { shared: true })) return { ok: false, existing: readServerLock(root) };
      unlock(fd);
      await setImmediate();
      if (!tryLock(fd)) return { ok: false, existing: readServerLock(root) };
    }
    const legacy = await liveServerLock(root);
    if (legacy !== null) return { ok: false, existing: legacy };
    fs.rmSync(serverLockPath(root), { force: true });
    held = true;
  } finally {
    if (!held) closeQuietly(fd);
  }

  let open = true;
  let published: ServerLock | null = null;
  return {
    ok: true,
    owner: {
      publish(lock: ServerLock): void {
        if (!open) throw new Error("Root ownership already released");
        published = lock;
        acquireServerLock(root, lock);
      },
      release(): void {
        if (!open) return;
        open = false;
        try {
          if (published !== null) releaseServerLock(root, published);
        } finally {
          closeQuietly(fd);
        }
      },
    },
  };
}

/** COMPAT(0.3.0): writes `<root>/server.lock` discovery metadata atomically. */
export function acquireServerLock(root: string, lock: ServerLock): void {
  const target = serverLockPath(root);
  const tmp = `${target}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(lock) + "\n");
    fs.renameSync(tmp, target);
  } catch (err) {
    fs.rmSync(tmp, { force: true });
    throw err;
  }
}

/** COMPAT(0.3.0): removes `<root>/server.lock` if it matches `expected` (or `process.pid`). */
export function releaseServerLock(root: string, expected?: ServerLock): void {
  try {
    const lock = readServerLock(root);
    const owned =
      lock !== null &&
      (expected !== undefined
        ? lock.pid === expected.pid &&
          lock.port === expected.port &&
          lock.startedAt === expected.startedAt
        : lock.pid === process.pid);
    if (owned) fs.rmSync(serverLockPath(root), { force: true });
  } catch {}
}
