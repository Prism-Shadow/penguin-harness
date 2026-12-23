/**
 * The programs running in a terminal: what the person started there that has not ended. The one
 * definition of a busy terminal, for whatever asks before it closes one.
 *
 * An interactive shell gives each job a process group of its own, in front, in the background (`&`)
 * or stopped (Ctrl+Z). So a job is a group of the shell's children on its terminal, other than the
 * shell's own. A helper of the prompt is in the shell's group, has a terminal of its own or is no
 * child of the shell, and is not counted.
 *
 * Nor is what goes on when the terminal closes: tmux and screen, whose programs run elsewhere, and a
 * job that ignores the hangup (`nohup`). macOS does not say which jobs ignore it, and no system says
 * which the shell has let go (`disown`), so those are counted although closing leaves them alone.
 *
 * A program that takes the shell's own place (`exec`) is not told from the shell, and not counted.
 *
 * `ps` says so on macOS and Linux. Windows has no process groups, so no terminal is busy there.
 */
import { execFile } from "node:child_process";
import path from "node:path";

const COLUMNS = ["pid", "ppid", "pgid", "tty", "stat"];
/** The signals a process ignores, as a hexadecimal mask; macOS's `ps` has no such column. */
const IGNORED = "ignored";
const HANGUP = 1n;

/** Linux names tmux's client "tmux: client". */
const GOES_ON = /^(tmux|screen)(:|$)/i;

/**
 * A program's name as `ps` has it: macOS gives the whole path, in which a folder may hold spaces. A
 * program that sets its own title ("vite /work/my project") is named by what stands before a path.
 */
function nameOf(listed: string): string {
  return listed.startsWith("/") ? path.basename(listed) : listed.replace(/ \/.*$/, "");
}

/**
 * The names of the jobs of each shell in `pids` that has some, out of the processes on their
 * terminals: lines of `ps` with {@link COLUMNS}, the ignored signals if `withIgnored`, and the name.
 */
export function jobsOf(pids: readonly number[], listing: string, withIgnored: boolean): string[][] {
  const processes = listing.split("\n").flatMap((line) => {
    const [pid, parent, group, terminal, state, ...rest] = line.trim().split(/\s+/);
    if (state === undefined) return [];
    const ignored = withIgnored ? BigInt(`0x${rest.shift() ?? 0}`) : 0n;
    return {
      pid: Number(pid),
      parent: Number(parent),
      group: Number(group),
      terminal,
      // Ended, and not yet collected by the shell.
      ended: state.startsWith("Z"),
      ignoresHangup: (ignored & HANGUP) !== 0n,
      name: nameOf(rest.join(" ")),
    };
  });
  const terminals = new Map(processes.map((one) => [one.pid, one.terminal]));
  return pids
    .map((shell) => {
      const jobs = new Map<number, string>();
      for (const one of processes) {
        // The shell leads its session, so its own group has its PID.
        if (one.parent !== shell || one.group === shell) continue;
        if (one.terminal !== terminals.get(shell)) continue;
        if (one.ended || one.ignoresHangup || GOES_ON.test(one.name)) continue;
        // A pipeline is one job, named by its first program.
        if (one.pid === one.group || !jobs.has(one.group)) jobs.set(one.group, one.name);
      }
      return [...jobs.values()];
    })
    .filter((names) => names.length > 0);
}

function ps(args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(process.platform === "darwin" ? "/bin/ps" : "ps", ["-ww", ...args], (err, stdout) => {
      // It exits with 1 when nothing matches: the shells have just ended.
      if (err !== null && err.code !== 1) reject(err);
      else resolve(stdout);
    });
  });
}

/** The names of the jobs in each terminal that has some, given the terminals' shells by PID. */
export async function runningJobs(pids: readonly number[]): Promise<string[][]> {
  if (pids.length === 0 || process.platform === "win32") return [];
  // Asked for by terminal: a list of every process takes seconds on a crowded machine.
  const terminals = (await ps(["-o", "tty=", "-p", pids.join(",")]))
    .split("\n")
    .map((line) => line.trim())
    .filter((name) => name !== "" && !name.startsWith("?"));
  if (terminals.length === 0) return [];
  const withIgnored = process.platform === "linux";
  const columns = [...COLUMNS, ...(withIgnored ? [IGNORED] : []), "comm"];
  const listing = await ps([
    ...columns.flatMap((name) => ["-o", `${name}=`]),
    "-t",
    [...new Set(terminals)].join(","),
  ]);
  return jobsOf(pids, listing, withIgnored);
}
