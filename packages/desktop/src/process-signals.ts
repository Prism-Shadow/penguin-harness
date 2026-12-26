/**
 * The real process ports behind update-drain.ts and server-choice.ts: signalling a pid,
 * Windows' `taskkill`, and asking whether a pid is still there. Kept apart from the
 * orchestration so that one is tested with fakes and this one is the only code that touches
 * other processes.
 */
import { execFile } from "node:child_process";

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

/**
 * Windows: `taskkill /PID <pid> /T /F` — the process and its children, forcibly; there is no
 * graceful signal for a windowless process. taskkill exits 128 for a pid that is not there, and
 * says "Access is denied" (in the system's language, so the exit code is what is read) with exit
 * code 1 when it may not.
 */
export function taskkill(pid: number): Promise<"sent" | "gone" | "denied"> {
  return new Promise((resolve) => {
    execFile(
      "taskkill",
      ["/PID", String(pid), "/T", "/F"],
      { windowsHide: true, timeout: 10_000 },
      (err) => {
        if (err === null) return resolve("sent");
        const code = (err as { code?: unknown }).code;
        if (code === 128) return resolve("gone");
        resolve(processAlive(pid) ? "denied" : "gone");
      },
    );
  });
}
