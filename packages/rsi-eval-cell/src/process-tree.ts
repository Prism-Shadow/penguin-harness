/**
 * Terminating a child and everything it started. A hook timeout or an eval deadline must leave no
 * orphan: on Windows the whole tree goes through `taskkill /T`, elsewhere the process group is
 * killed, and a direct kill is the fallback when the group is already gone.
 */
import { spawn, type ChildProcess } from "node:child_process";

export async function killProcessTree(child: ChildProcess): Promise<void> {
  const pid = child.pid;
  if (pid === undefined || child.killed) return;
  if (process.platform === "win32") {
    await new Promise<void>((resolve) => {
      try {
        const killer = spawn("taskkill", ["/T", "/F", "/PID", String(pid)], {
          stdio: "ignore",
          windowsHide: true,
        });
        killer.on("error", () => resolve());
        killer.on("close", () => resolve());
      } catch {
        resolve();
      }
    });
  } else {
    try {
      process.kill(-pid, "SIGKILL");
    } catch {
      // Process group may already be gone; fall through to direct kill.
    }
  }
  try {
    child.kill("SIGKILL");
  } catch {
    // Process already exited.
  }
}
