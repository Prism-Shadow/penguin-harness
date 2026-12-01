/**
 * One adapter process per state directory. The lock file records a pid; a pid that is gone is
 * a crashed holder and is taken over. A live pid keeps the directory.
 */
import { closeSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

export function acquireAdapterLock(stateDir: string): () => void {
  mkdirSync(stateDir, { recursive: true });
  const lockPath = path.join(stateDir, "adapter.lock");
  for (;;) {
    try {
      const fd = openSync(lockPath, "wx");
      try {
        writeFileSync(fd, `${process.pid}\n`);
      } finally {
        closeSync(fd);
      }
      let released = false;
      const release = (): void => {
        if (released) return;
        released = true;
        let current = "";
        try {
          current = readFileSync(lockPath, "utf8");
        } catch {
          return;
        }
        if (current.trim() === String(process.pid)) rmSync(lockPath, { force: true });
      };
      process.on("exit", release);
      return release;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      if (lockIsStale(lockPath)) {
        rmSync(lockPath, { force: true });
        continue;
      }
      throw new Error(`An rsi-adapter is already running (${lockPath}).`);
    }
  }
}

function lockIsStale(lockPath: string): boolean {
  let text = "";
  try {
    text = readFileSync(lockPath, "utf8");
  } catch {
    return true;
  }
  const pid = Number(text.trim());
  if (!Number.isInteger(pid) || pid <= 0) return true;
  return !pidAlive(pid);
}

function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== "ESRCH";
  }
}
