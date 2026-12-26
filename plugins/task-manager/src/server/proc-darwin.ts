/**
 * macOS's reading (proc.ts): one `ps` spawn per reading covers every process —
 * `ps -A -o pid=,ppid=,rss=,time=` — and the named pids' subtrees are summed from that table
 * (proc-table.ts). `ps` needs no privilege for any of these columns, and `time` is the same
 * cumulative user-plus-system CPU time Linux's `/proc/<pid>/stat` counts, so the share of one
 * core comes out the same way: the difference between two readings over the time between them.
 * (`%cpu` is not used: on macOS it is a decaying average, a different figure.)
 *
 * The parser is pure and pinned with captured output; the sampler takes its runner and its clock.
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { samplesFromTable, wait, type ProcRow, type ProcSampler } from "./proc-table.js";

const execFileAsync = promisify(execFile);

/** The one command a reading runs. */
export const PS_ARGS = ["-A", "-o", "pid=,ppid=,rss=,time="] as const;

/**
 * `ps`'s `time` column as milliseconds: `[[dd-]hh:]mm:ss[.cc]` — macOS prints `mm:ss.cc` with
 * the minutes unbounded (`123:45.67`), procps prints `[dd-]hh:mm:ss`. Null when it is neither.
 */
export function parsePsTime(text: string): number | null {
  const match = /^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)$/.exec(text.trim());
  if (match === null) return null;
  const [, days, hours, minutes, seconds] = match;
  const total =
    Number(days ?? 0) * 86_400 +
    Number(hours ?? 0) * 3_600 +
    Number(minutes) * 60 +
    Number(seconds);
  return Number.isFinite(total) ? Math.round(total * 1000) : null;
}

/** `ps -A -o pid=,ppid=,rss=,time=` as a table; a line that is not four such columns is skipped. */
export function parsePsTable(stdout: string): Map<number, ProcRow> {
  const table = new Map<number, ProcRow>();
  for (const line of stdout.split("\n")) {
    const cols = line.trim().split(/\s+/);
    if (cols.length !== 4) continue;
    const pid = Number(cols[0]);
    const ppid = Number(cols[1]);
    const rssKb = Number(cols[2]);
    const cpuMs = parsePsTime(cols[3]!);
    if (!Number.isInteger(pid) || pid <= 0 || !Number.isInteger(ppid) || ppid < 0) continue;
    if (!Number.isFinite(rssKb) || cpuMs === null) continue;
    table.set(pid, { ppid, cpuMs, memoryBytes: rssKb * 1024 });
  }
  return table;
}

/** Runs `ps` once and answers its output. */
export type PsRunner = () => Promise<string>;

export const runPs: PsRunner = async () =>
  (
    await execFileAsync("/bin/ps", [...PS_ARGS], {
      timeout: 10_000,
      maxBuffer: 16 * 1024 * 1024,
      windowsHide: true,
    })
  ).stdout;

/** The macOS sampler: two `ps` tables. `now` is a millisecond clock. */
export function darwinSampler(
  run: PsRunner = runPs,
  now: () => number = () => performance.now(),
): ProcSampler {
  return {
    async read(pids, intervalMs) {
      const startedAt = now();
      const before = samplesFromTable(parsePsTable(await run()), pids);
      if (before.size === 0) return { before, after: new Map(), elapsedMs: 0 };
      await wait(intervalMs);
      const secondAt = now();
      const after = samplesFromTable(parsePsTable(await run()), [...before.keys()]);
      return { before, after, elapsedMs: secondAt - startedAt };
    },
  };
}
