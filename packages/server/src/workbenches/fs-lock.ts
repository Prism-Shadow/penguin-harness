/**
 * Leaf durability and cross-process OS-kernel locking helpers shared across workbench migration,
 * restore recovery, and deletion journaling without circular module imports (R9 Server Nit #2).
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type { DatabaseSync as DatabaseSyncType } from "node:sqlite";

const LOCK_WAIT_MS = 30_000;
const LOCK_POLL_MS = 25;

/** Re-entrant AsyncLocalStorage tracking which lock file paths THIS async context already holds. */
const fileLockScope = new AsyncLocalStorage<ReadonlySet<string>>();

function getDatabaseSyncCtor(): typeof DatabaseSyncType {
  // Load via `process.getBuiltinModule` (idiomatic across penguin-server) so esbuild/tsup never
  // strips the `node:` prefix when bundling downstream consumers like packages/desktop.
  const mod = process.getBuiltinModule("node:sqlite") as typeof import("node:sqlite") | undefined;
  if (!mod?.DatabaseSync) {
    throw new Error("built-in node:sqlite module is unavailable");
  }
  return mod.DatabaseSync;
}

/**
 * OS-kernel-enforced cross-process exclusive lock backed by Node's built-in `node:sqlite`
 * (`BEGIN EXCLUSIVE` with `timeout: 0`, POSIX fcntl / Windows LockFileEx).
 * Automatically released by the OS kernel on crash/SIGKILL — zero stale locks, zero PID/timeout
 * stealing, zero unlink races.
 */
export async function withFileLock<T>(lockFilePath: string, fn: () => Promise<T>): Promise<T> {
  const key = path.resolve(lockFilePath);
  const held = fileLockScope.getStore();
  if (held?.has(key)) return fn();

  await fs.mkdir(path.dirname(key), { recursive: true });
  const DatabaseSync = getDatabaseSyncCtor();
  const deadline = Date.now() + LOCK_WAIT_MS;
  while (true) {
    let db: DatabaseSyncType | null = null;
    try {
      db = new DatabaseSync(key, { timeout: 0 });
      db.exec("BEGIN EXCLUSIVE");
    } catch (err) {
      try {
        db?.close();
      } catch {
        // ignore
      }
      const errcode = (err as { errcode?: unknown }).errcode;
      // SQLITE_BUSY (5) / SQLITE_LOCKED (6): another live process or connection holds the lock.
      if (errcode === 5 || errcode === 6) {
        if (Date.now() >= deadline) {
          throw new Error(`timed out waiting for cross-process lock on ${key}`);
        }
        await new Promise((r) => setTimeout(r, LOCK_POLL_MS));
        continue;
      }
      throw err;
    }
    try {
      const nextHeld = new Set(held);
      nextHeld.add(key);
      try {
        return await fileLockScope.run(nextHeld, fn);
      } finally {
        try {
          db.exec("COMMIT");
        } catch {
          try {
            db.exec("ROLLBACK");
          } catch {
            // ignore
          }
        }
      }
    } finally {
      db.close();
    }
  }
}

export async function withCrossProcessMigrationLock<T>(
  journal: string,
  fn: () => Promise<T>,
): Promise<T> {
  return withFileLock(path.join(journal, ".migration-lock.sqlite"), fn);
}

/** Flush file bytes to disk. */
export async function fsyncFile(filePath: string): Promise<void> {
  let fh: fs.FileHandle | null = null;
  try {
    fh = await fs.open(filePath, "r+");
    await fh.sync();
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "EACCES" || code === "EPERM" || code === "EROFS") {
      // Fallback to read-only descriptor sync when file is read-only.
      const ro = await fs.open(filePath, "r");
      try {
        await ro.sync();
      } finally {
        await ro.close().catch(() => undefined);
      }
      return;
    }
    if (code !== "EINVAL" && code !== "EBADF") throw err;
  } finally {
    await fh?.close().catch(() => undefined);
  }
}

/** Flush directory metadata on POSIX; tolerate filesystems/platforms that disallow directory fsync. */
export async function fsyncDir(dirPath: string): Promise<void> {
  if (process.platform === "win32") return;
  let fh: fs.FileHandle | null = null;
  try {
    fh = await fs.open(dirPath, "r");
    await fh.sync();
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (
      code !== "EINVAL" &&
      code !== "EBADF" &&
      code !== "EPERM" &&
      code !== "EISDIR" &&
      code !== "ENOENT"
    ) {
      throw err;
    }
  } finally {
    await fh?.close().catch(() => undefined);
  }
}

/** Atomically write `data` to `destPath` via temp-file + fsync + rename + parent-dir fsync. */
export async function writeFileAtomicDurable(
  destPath: string,
  data: string | Uint8Array,
): Promise<void> {
  const dir = path.dirname(destPath);
  await fs.mkdir(dir, { recursive: true });
  const tmp = path.join(dir, `.tmp-${path.basename(destPath)}-${randomBytes(4).toString("hex")}`);
  let fh: fs.FileHandle | null = null;
  try {
    fh = await fs.open(tmp, "wx");
    await fh.writeFile(data);
    await fh.sync();
    await fh.close();
    fh = null;
    await fs.rename(tmp, destPath);
    await fsyncDir(dir);
  } catch (err) {
    if (fh !== null) await fh.close().catch(() => undefined);
    await fs.unlink(tmp).catch(() => undefined);
    throw err;
  }
}

/**
 * Durable DELETE intent record stored under `<agentDir>/.workbench-migration/deleting/<id>.json`
 * so crash recovery distinguishes committed vs aborted DELETEs, runs BEFORE history or ID reuse,
 * and retires only after Git removal + staged dir + auxiliary dirs are all removed (R9 Major #5).
 */
export interface DeleteIntent {
  version: 1;
  id: string;
  trashName: string;
  phase: "deleting" | "aborting";
}

export function deleteIntentDir(agentDir: string): string {
  return path.join(agentDir, ".workbench-migration", "deleting");
}

export function deleteIntentPath(agentDir: string, workbenchId: string): string {
  return path.join(deleteIntentDir(agentDir), `${workbenchId}.json`);
}

export async function writeDeleteIntent(agentDir: string, intent: DeleteIntent): Promise<void> {
  const dir = deleteIntentDir(agentDir);
  await writeFileAtomicDurable(
    deleteIntentPath(agentDir, intent.id),
    `${JSON.stringify(intent)}\n`,
  );
  await fsyncDir(path.dirname(dir));
  await fsyncDir(agentDir);
}

export async function clearDeleteIntent(agentDir: string, workbenchId: string): Promise<void> {
  const p = deleteIntentPath(agentDir, workbenchId);
  await fs.unlink(p).catch((err) => {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  });
  await fsyncDir(deleteIntentDir(agentDir));
  await fs.rmdir(deleteIntentDir(agentDir)).catch(() => undefined);
}

export function parseDeleteIntent(raw: string, expectedId: string): DeleteIntent | null {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const obj = parsed as Partial<DeleteIntent>;
    if (
      obj.version !== 1 ||
      obj.id !== expectedId ||
      typeof obj.trashName !== "string" ||
      !/^\.deleting-[A-Za-z0-9][A-Za-z0-9._-]*-[0-9a-f]{8}\.penguin-tmp$/.test(obj.trashName) ||
      (obj.phase !== "deleting" && obj.phase !== "aborting")
    ) {
      return null;
    }
    return { version: 1, id: obj.id, trashName: obj.trashName, phase: obj.phase };
  } catch {
    return null;
  }
}
