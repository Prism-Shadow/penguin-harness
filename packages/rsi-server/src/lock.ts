import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export interface ServerLock {
  pid: number;
  port: number;
  host: string;
  startedAt: string;
}

const LOCK_NAME = "server.lock";
const TOKEN_NAME = "admin-token";

export function serverLockPath(dataDir: string): string {
  return path.join(dataDir, LOCK_NAME);
}

export function adminTokenPath(dataDir: string): string {
  return path.join(dataDir, TOKEN_NAME);
}

export function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

export function readServerLock(dataDir: string): ServerLock | null {
  let text: string;
  try {
    text = fs.readFileSync(serverLockPath(dataDir), "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    return null;
  }
  try {
    const parsed = JSON.parse(text) as Partial<ServerLock>;
    if (
      typeof parsed.pid !== "number" ||
      typeof parsed.port !== "number" ||
      typeof parsed.host !== "string" ||
      typeof parsed.startedAt !== "string"
    ) {
      return null;
    }
    return { pid: parsed.pid, port: parsed.port, host: parsed.host, startedAt: parsed.startedAt };
  } catch {
    return null;
  }
}

export function isServerLockLive(lock: ServerLock | null): lock is ServerLock {
  return lock !== null && isProcessAlive(lock.pid);
}

/**
 * One server per data dir. A lock whose pid is gone is stale and replaced.
 * A live pid, including this process, refuses the start until `releaseServerLock`.
 */
export function acquireServerLock(
  dataDir: string,
  fields: { host: string; port: number },
): ServerLock {
  fs.mkdirSync(dataDir, { recursive: true });
  const lock: ServerLock = {
    pid: process.pid,
    port: fields.port,
    host: fields.host,
    startedAt: new Date().toISOString(),
  };
  const target = serverLockPath(dataDir);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = fs.openSync(target, "wx");
      try {
        fs.writeFileSync(fd, `${JSON.stringify(lock)}\n`);
      } finally {
        fs.closeSync(fd);
      }
      return lock;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
      const existing = readServerLock(dataDir);
      if (isServerLockLive(existing)) {
        throw new Error(`rsi-server already running (pid ${existing.pid}, port ${existing.port})`);
      }
      fs.rmSync(target, { force: true });
    }
  }
  throw new Error("could not acquire the rsi-server lock");
}

export function updateServerLock(
  dataDir: string,
  patch: Partial<Pick<ServerLock, "port" | "host">>,
): void {
  const existing = readServerLock(dataDir);
  if (existing === null || existing.pid !== process.pid) return;
  const next: ServerLock = { ...existing, ...patch };
  fs.writeFileSync(serverLockPath(dataDir), `${JSON.stringify(next)}\n`);
}

export function releaseServerLock(dataDir: string): void {
  try {
    const lock = readServerLock(dataDir);
    if (lock !== null && lock.pid === process.pid)
      fs.rmSync(serverLockPath(dataDir), { force: true });
  } catch {
    // A leftover lock is stale once this pid is gone, and the next start replaces it.
  }
}

/**
 * `RSI_ADMIN_TOKEN` wins and is not written to disk.
 * Otherwise the existing file is reused, or a new 32-byte base64url token is created at mode 0o600.
 */
export function loadOrCreateAdminToken(dataDir: string, envToken?: string): string {
  if (envToken !== undefined && envToken !== "") return envToken;
  fs.mkdirSync(dataDir, { recursive: true });
  const file = adminTokenPath(dataDir);
  const existing = readTokenFile(file);
  if (existing !== null) return existing;
  const token = randomBytes(32).toString("base64url");
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${token}\n`, { mode: 0o600 });
  try {
    fs.chmodSync(tmp, 0o600);
  } catch {
    // Windows may reject the mode bit; the file is still owner-written.
  }
  try {
    fs.renameSync(tmp, file);
  } catch (err) {
    fs.rmSync(tmp, { force: true });
    const raced = readTokenFile(file);
    if (raced !== null) return raced;
    throw err;
  }
  try {
    fs.chmodSync(file, 0o600);
  } catch {
    // Same as the temp file: the mode is best-effort on Windows.
  }
  return token;
}

function readTokenFile(file: string): string | null {
  try {
    const text = fs.readFileSync(file, "utf8").trim();
    return text === "" ? null : text;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}
