/**
 * What a process costs right now — its share of one CPU core and its resident memory — read
 * without elevation on each platform the server runs on. Each platform's reading is its own
 * module behind one interface ({@link ProcSampler}, proc-table.ts):
 * - Linux (`proc-linux.ts`): `/proc/<pid>/stat`, `status` and the children list, per named pid;
 * - macOS (`proc-darwin.ts`): one `ps` spawn per reading, covering every process;
 * - Windows (`proc-win32.ts`): one PowerShell spawn that takes both readings itself.
 * Anywhere else there is no sampler, and every figure is null.
 *
 * A CPU figure needs two readings: a process's cumulative CPU time (user plus system) at each, and
 * the difference over the time that actually passed between them is its share of ONE core — in
 * percent with one decimal, capped at 100, since the tree asks what one task costs and not what a
 * thread pool does. Memory is the resident set (the working set on Windows) at the second reading.
 * A pid's figures include its live descendants.
 *
 * Nothing here runs on its own: the route measures only while an administrator has turned the
 * plugin's `collectSystemUsage` setting on (routes.ts).
 */
import { darwinSampler } from "./proc-darwin.js";
import { linuxSampler } from "./proc-linux.js";
import type { ProcSample, ProcSampler } from "./proc-table.js";
import { win32Sampler } from "./proc-win32.js";

export type { ProcReadings, ProcSample, ProcSampler } from "./proc-table.js";

/** The interval between the two readings a CPU figure needs, when the caller names none. */
export const DEFAULT_SAMPLE_INTERVAL_MS = 200;

/**
 * The CPU share of one core between two readings of the same process, in percent with one
 * decimal, capped at 100. Null when no time passed, or the CPU time went backwards (the pid was
 * reused between the readings).
 */
export function cpuPercentBetween(
  before: ProcSample,
  after: ProcSample,
  elapsedMs: number,
): number | null {
  if (!(elapsedMs > 0)) return null;
  const usedMs = after.cpuMs - before.cpuMs;
  if (usedMs < 0) return null;
  return Math.min(100, Math.round((usedMs / elapsedMs) * 1000) / 10);
}

/** This platform's sampler, or null where there is none. */
export function samplerFor(platform: NodeJS.Platform = process.platform): ProcSampler | null {
  switch (platform) {
    case "linux":
      return linuxSampler();
    case "darwin":
      return darwinSampler();
    case "win32":
      return win32Sampler();
    default:
      return null;
  }
}

/** What one process costs right now. */
export interface ProcessUsage {
  /** Share of one CPU core in percent; null when the process could not be read twice. */
  cpu: number | null;
  /** Resident memory in bytes; null when the process could not be read. */
  memory: number | null;
}

/**
 * What every named pid costs right now: two readings, about `intervalMs` apart. A pid gone in
 * either reading has no figures — it exited while the tree was being built, which is not an
 * error — and a sampler that fails (a spawn refused, a timeout) leaves every figure null rather
 * than failing the tree. `onError` hears that failure.
 */
export async function measureProcesses(
  pids: readonly number[],
  opts: {
    intervalMs?: number;
    sampler?: ProcSampler | null;
    onError?: (err: unknown) => void;
  } = {},
): Promise<Map<number, ProcessUsage>> {
  const out = new Map<number, ProcessUsage>();
  if (pids.length === 0) return out;
  for (const pid of pids) out.set(pid, { cpu: null, memory: null });
  const sampler = opts.sampler === undefined ? samplerFor() : opts.sampler;
  const valid = pids.filter((pid) => Number.isInteger(pid) && pid > 0);
  if (sampler === null || valid.length === 0) return out;
  let readings;
  try {
    readings = await sampler.read(valid, opts.intervalMs ?? DEFAULT_SAMPLE_INTERVAL_MS);
  } catch (err) {
    opts.onError?.(err);
    return out;
  }
  for (const pid of valid) {
    const first = readings.before.get(pid);
    const second = readings.after.get(pid);
    if (first === undefined || second === undefined) continue;
    out.set(pid, {
      cpu: cpuPercentBetween(first, second, readings.elapsedMs),
      memory: second.memoryBytes,
    });
  }
  return out;
}
