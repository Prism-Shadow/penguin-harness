/**
 * The real process ports behind update-drain.ts and server-choice.ts: signalling a pid,
 * Windows' `taskkill`, and asking whether a pid is still there. Kept apart from the
 * orchestration so that one is tested with fakes and this one is the only code that touches
 * other processes.
 */
import { execFile } from "node:child_process";
import path from "node:path";

/** POSIX signal: "gone" for ESRCH, "denied" for EPERM. */
export function signalProcess(pid: number, sig: "SIGTERM" | "SIGKILL"): "sent" | "gone" | "denied" {
  try {
    process.kill(pid, sig);
    return "sent";
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM" ? "denied" : "gone";
  }
}

/** Whether `pid` exists; one this user may not signal still exists. */
export function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** Absolute path to Windows `taskkill.exe` under SystemRoot. */
export function windowsTaskkillPath(env: NodeJS.ProcessEnv = process.env): string {
  const systemRoot = env.SystemRoot || "C:\\Windows";
  return path.win32.join(systemRoot, "System32", "taskkill.exe");
}

export type SignalResult = "sent" | "gone" | "denied";
export type SignalFn = (pid: number, sig: "SIGTERM" | "SIGKILL") => SignalResult;

/**
 * Classifies `taskkill /PID <pid> /T /F` completion. Exit 128 means the PID is gone; any other
 * error (including exit 1 when a transient child exited mid-tree-walk) falls back to direct
 * `TerminateProcess` via `signalProcess(pid, "SIGKILL")` so only a true `EPERM` reports "denied".
 */
export function classifyTaskkillError(
  pid: number,
  err: Error | null,
  fallbackSignal: SignalFn = signalProcess,
): SignalResult {
  if (err === null) return "sent";
  const code = (err as { code?: unknown }).code;
  if (code === 128) return "gone";
  return fallbackSignal(pid, "SIGKILL");
}

/**
 * Windows: `taskkill /PID <pid> /T /F` — the process and its children, forcibly; there is no
 * graceful signal for a windowless process. taskkill exits 128 for a pid that is not there, and
 * can exit 1 either for "Access is denied" or when a transient child exited mid-walk.
 */
export function taskkill(pid: number): Promise<"sent" | "gone" | "denied"> {
  return new Promise((resolve) => {
    execFile(
      windowsTaskkillPath(),
      ["/PID", String(pid), "/T", "/F"],
      { windowsHide: true, timeout: 10_000 },
      (err) => {
        resolve(classifyTaskkillError(pid, err));
      },
    );
  });
}
