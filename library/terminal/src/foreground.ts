/**
 * Which shells have a program in front: something the person started there that has not ended. The
 * one definition of a busy terminal, for whatever asks before it ends one.
 *
 * An interactive shell gives each job a process group of its own and hands it the terminal, so the
 * terminal's foreground group is the shell's own while the shell waits at its prompt, and another
 * one while a program runs. A job sent to the background with `&` gives the terminal back and is
 * not counted, nor is a helper a prompt theme keeps running beside the shell.
 *
 * Linux says so in /proc, macOS through `ps`. Windows has no process groups, so no shell is busy
 * there.
 */
import { execFile } from "node:child_process";
import fsp from "node:fs/promises";

/** The terminal's foreground group off a line of /proc/<pid>/stat, or null when it has none. */
export function foregroundGroupOf(stat: string): number | null {
  // The name before it is in parentheses and may hold spaces and parentheses of its own.
  // Behind it: state, parent, group, session, terminal, the terminal's foreground group.
  const pgid = Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[5]);
  return Number.isInteger(pgid) && pgid > 0 ? pgid : null;
}

/** Each shell's foreground group off the lines of `ps -o pid=,tpgid=`. */
export function foregroundGroupsOf(listing: string): Map<number, number> {
  const groups = new Map<number, number>();
  for (const line of listing.split("\n")) {
    const [pid, group] = line.trim().split(/\s+/).map(Number);
    if (pid !== undefined && group !== undefined && group > 0) groups.set(pid, group);
  }
  return groups;
}

async function foregroundGroups(pids: readonly number[]): Promise<Map<number, number>> {
  if (process.platform === "linux") {
    const groups = new Map<number, number>();
    await Promise.all(
      pids.map(async (pid) => {
        // A shell that has just ended has no entry, and nothing in front.
        const stat = await fsp.readFile(`/proc/${pid}/stat`, "utf8").catch(() => "");
        const group = foregroundGroupOf(stat);
        if (group !== null) groups.set(pid, group);
      }),
    );
    return groups;
  }
  return new Promise((resolve, reject) => {
    execFile("/bin/ps", ["-o", "pid=,tpgid=", "-p", pids.join(",")], (err, stdout) => {
      // It exits with 1 when none of them is there any more; anything else is a real failure.
      if (err !== null && err.code !== 1) reject(err);
      else resolve(foregroundGroupsOf(stdout));
    });
  });
}

/** Those of the given shells (by PID) that have a program in front. */
export async function busyShells(pids: readonly number[]): Promise<number[]> {
  if (pids.length === 0 || process.platform === "win32") return [];
  const groups = await foregroundGroups(pids);
  // The shell leads its session, so its own group has its PID.
  return pids.filter((pid) => (groups.get(pid) ?? pid) !== pid);
}
