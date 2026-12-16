/**
 * The vocabulary every platform's process reading shares (proc.ts names the platforms): what one
 * reading of a process is, what a platform's sampler answers, and — for the platforms that read
 * the whole process table at once (macOS, Windows) — how a table becomes per-pid figures.
 *
 * A pid's figures include its live descendants, so a shell wrapper's child commands count with
 * it; the walk is bounded at {@link MAX_TREE_PIDS} processes.
 */

/** One process (with its live descendants) at one instant. */
export interface ProcSample {
  /** Cumulative CPU time, user plus system, in milliseconds. */
  cpuMs: number;
  /** Resident memory in bytes (the working set on Windows). */
  memoryBytes: number;
}

/** Two readings of the named pids and the time that actually passed between them. */
export interface ProcReadings {
  before: Map<number, ProcSample>;
  after: Map<number, ProcSample>;
  elapsedMs: number;
}

/** One platform's way of reading processes, without elevation. */
export interface ProcSampler {
  /**
   * Reads every pid of `pids` twice, about `intervalMs` apart. A pid gone in a reading is absent
   * from it; a sampler that cannot read at all rejects.
   */
  read(pids: readonly number[], intervalMs: number): Promise<ProcReadings>;
}

/** One row of a whole-machine process table. */
export interface ProcRow {
  ppid: number;
  cpuMs: number;
  memoryBytes: number;
  /** When the process started, on any clock the table uses throughout; absent where unknown. */
  startedMs?: number;
}

export type ProcTable = ReadonlyMap<number, ProcRow>;

/** How many processes one pid's figures may sum: the pid and up to this many minus one descendants. */
export const MAX_TREE_PIDS = 64;

/**
 * Each pid of `pids` that the table holds, summed with its live descendants. A child that started
 * before its parent is not its child — its parent pid was reused (Windows keeps a dead parent's
 * pid in ParentProcessId) — and is left out.
 */
export function samplesFromTable(
  table: ProcTable,
  pids: readonly number[],
): Map<number, ProcSample> {
  const children = new Map<number, number[]>();
  for (const [pid, row] of table) {
    if (row.ppid === pid) continue;
    const list = children.get(row.ppid) ?? [];
    list.push(pid);
    children.set(row.ppid, list);
  }
  const out = new Map<number, ProcSample>();
  for (const pid of pids) {
    const root = table.get(pid);
    if (root === undefined) continue;
    let cpuMs = root.cpuMs;
    let memoryBytes = root.memoryBytes;
    const visited = new Set<number>([pid]);
    const queue = [pid];
    while (queue.length > 0 && visited.size < MAX_TREE_PIDS) {
      const current = queue.shift()!;
      const parent = table.get(current)!;
      for (const child of children.get(current) ?? []) {
        if (visited.has(child) || visited.size >= MAX_TREE_PIDS) continue;
        const row = table.get(child)!;
        if (
          parent.startedMs !== undefined &&
          row.startedMs !== undefined &&
          row.startedMs < parent.startedMs
        ) {
          continue;
        }
        visited.add(child);
        cpuMs += row.cpuMs;
        memoryBytes += row.memoryBytes;
        queue.push(child);
      }
    }
    out.set(pid, { cpuMs, memoryBytes });
  }
  return out;
}

/** A wait that never rejects: the interval between two readings. */
export const wait = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
