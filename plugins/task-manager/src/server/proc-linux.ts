/**
 * Linux's reading (proc.ts): `/proc/<pid>/stat` and `/proc/<pid>/status` of each named pid and of
 * its descendants, found through `/proc/<pid>/task/<pid>/children`. Only the named pids' subtrees
 * are read, never the whole table.
 *
 * `/proc/<pid>/stat` keeps its fields positional, but the command name in field 2 is parenthesised
 * and may itself hold spaces or parentheses, so the fields after it are counted from the LAST `)`.
 * Its `utime + stime` are clock ticks since the process started.
 *
 * The parsers are pure — they take text, not the machine — so the suite pins them with fixtures,
 * and the sampler takes its reader, so the suite never reads the host's own `/proc`.
 */
import fs from "node:fs/promises";
import { MAX_TREE_PIDS, wait, type ProcSample, type ProcSampler } from "./proc-table.js";

/** Linux's own unit for `/proc/<pid>/stat`'s CPU fields (`sysconf(_SC_CLK_TCK)`): 100 on every kernel that publishes the file. */
export const CLOCK_TICKS_PER_SECOND = 100;

/** `utime` and `stime` are fields 14 and 15; field 3 is `state`, so they are the 12th and 13th after the name. */
const UTIME_INDEX = 14 - 3;
const STIME_INDEX = 15 - 3;

/**
 * A `/proc/<pid>/stat` line as its CPU ticks: null when the text is not one — a process that
 * exited between listing and reading, or a kernel that shaped the file differently.
 */
export function parseStatCpuTicks(stat: string): number | null {
  // The command name is field 2, between the first "(" and the LAST ")": it may hold both.
  const open = stat.indexOf("(");
  const close = stat.lastIndexOf(")");
  if (open < 0 || close < open) return null;
  const fields = stat
    .slice(close + 1)
    .trim()
    .split(/\s+/);
  if (fields.length <= STIME_INDEX) return null;
  const utime = Number(fields[UTIME_INDEX]);
  const stime = Number(fields[STIME_INDEX]);
  if (!Number.isFinite(utime) || !Number.isFinite(stime)) return null;
  return utime + stime;
}

/** A `/proc/<pid>/status` text as its resident memory in bytes: null when it names none. */
export function parseStatusMemoryBytes(status: string): number | null {
  // "VmRSS:\t   1234 kB" — the kernel's own unit for every Vm* line.
  const match = /^VmRSS:\s+(\d+)\s+kB$/m.exec(status);
  if (match === null) return null;
  const kb = Number(match[1]);
  return Number.isFinite(kb) ? kb * 1024 : null;
}

/** Reads a file of `/proc` as text; injected so the suite never reads the host's own. */
export type ProcReader = (file: string) => Promise<string>;

/** The real `/proc`. */
export const readProcFile: ProcReader = (file) => fs.readFile(file, "utf8");

/** A single process's own two files, as one reading. */
async function sampleSinglePid(pid: number, readFile: ProcReader): Promise<ProcSample | null> {
  const stat = await readFile(`/proc/${pid}/stat`).catch(() => null);
  if (stat === null) return null;
  const cpuTicks = parseStatCpuTicks(stat);
  if (cpuTicks === null) return null;
  const status = await readFile(`/proc/${pid}/status`).catch(() => null);
  return {
    cpuMs: (cpuTicks * 1000) / CLOCK_TICKS_PER_SECOND,
    memoryBytes: status === null ? 0 : (parseStatusMemoryBytes(status) ?? 0),
  };
}

/** One reading of a pid with its live descendants; null when the pid is gone or unreadable. */
export async function sampleProc(pid: number, readFile: ProcReader): Promise<ProcSample | null> {
  if (!Number.isInteger(pid) || pid <= 0) return null;
  const root = await sampleSinglePid(pid, readFile);
  if (root === null) return null;
  let { cpuMs, memoryBytes } = root;
  const visited = new Set<number>([pid]);
  const queue: number[] = [pid];
  while (queue.length > 0 && visited.size < MAX_TREE_PIDS) {
    const current = queue.shift()!;
    const childrenRaw = await readFile(`/proc/${current}/task/${current}/children`).catch(
      () => null,
    );
    if (childrenRaw === null) continue;
    for (const token of childrenRaw.trim().split(/\s+/)) {
      if (token.length === 0) continue;
      const childPid = Number.parseInt(token, 10);
      if (!Number.isInteger(childPid) || childPid <= 0 || visited.has(childPid)) continue;
      visited.add(childPid);
      const child = await sampleSinglePid(childPid, readFile);
      if (child !== null) {
        cpuMs += child.cpuMs;
        memoryBytes += child.memoryBytes;
        queue.push(childPid);
      }
      if (visited.size >= MAX_TREE_PIDS) break;
    }
  }
  return { cpuMs, memoryBytes };
}

async function readAll(
  pids: readonly number[],
  readFile: ProcReader,
): Promise<Map<number, ProcSample>> {
  const out = new Map<number, ProcSample>();
  for (const pid of pids) {
    const sample = await sampleProc(pid, readFile);
    if (sample !== null) out.set(pid, sample);
  }
  return out;
}

/** The Linux sampler: each pid's subtree, read twice. `now` is a millisecond clock. */
export function linuxSampler(
  readFile: ProcReader = readProcFile,
  now: () => number = () => performance.now(),
): ProcSampler {
  return {
    async read(pids, intervalMs) {
      const startedAt = now();
      const before = await readAll(pids, readFile);
      // Nothing to compare against: no second reading, and no wait for it.
      if (before.size === 0) return { before, after: new Map(), elapsedMs: 0 };
      await wait(intervalMs);
      const secondAt = now();
      const after = await readAll([...before.keys()], readFile);
      return { before, after, elapsedMs: secondAt - startedAt };
    },
  };
}
