/**
 * Windows's reading (proc.ts): ONE PowerShell spawn takes both readings itself — PowerShell
 * starts in hundreds of milliseconds, unevenly, so two spawns would put an unknown amount of
 * startup between the readings. Each reading stamps the time (`[DateTime]::UtcNow.Ticks`) and
 * lists every process from `Get-CimInstance Win32_Process`: pid, parent pid, kernel plus user time
 * (100 ns units), working set (bytes) and creation time. None of it needs elevation for the
 * processes this server started.
 *
 * `ParentProcessId` keeps a dead parent's pid, which Windows may hand to a new process, so a
 * child that started before its supposed parent is not counted with it (proc-table.ts).
 *
 * The parser is pure and pinned with captured output; the sampler takes its runner.
 */
import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import { samplesFromTable, type ProcRow, type ProcSampler } from "./proc-table.js";

const execFileAsync = promisify(execFile);

/** Windows's 100 ns ticks per millisecond. */
const TICKS_PER_MS = 10_000;

/** The script: a reading, a pause, a reading. `intervalMs` is an integer the caller checked. */
export function win32Script(intervalMs: number): string {
  const reading =
    "'T ' + [DateTime]::UtcNow.Ticks; " +
    "Get-CimInstance Win32_Process | ForEach-Object { '{0} {1} {2} {3} {4}' -f " +
    "$_.ProcessId, $_.ParentProcessId, ([UInt64]$_.KernelModeTime + [UInt64]$_.UserModeTime), " +
    "[UInt64]$_.WorkingSetSize, $(if ($_.CreationDate) { $_.CreationDate.ToFileTimeUtc() } else { 0 }) }";
  return `${reading}; Start-Sleep -Milliseconds ${Math.max(0, Math.round(intervalMs))}; ${reading}`;
}

/** One reading as the script prints it. */
export interface Win32Reading {
  /** The stamp, in milliseconds on Windows's own clock. */
  atMs: number;
  table: Map<number, ProcRow>;
}

/**
 * A clock reading in 100 ns ticks as whole milliseconds. Through BigInt: `DateTime` ticks (since
 * year 1) and FILETIMEs (since 1601) are past 2^53, where a Number no longer holds every tick.
 */
function ticksToMs(digits: string): number {
  return Number(BigInt(digits) / BigInt(TICKS_PER_MS));
}

/** The script's output as its readings, in order; a line that is not a stamp or a row is skipped. */
export function parseWin32Readings(stdout: string): Win32Reading[] {
  const readings: Win32Reading[] = [];
  for (const raw of stdout.split(/\r?\n/)) {
    const line = raw.trim();
    const stamp = /^T (\d+)$/.exec(line);
    if (stamp !== null) {
      readings.push({ atMs: ticksToMs(stamp[1]!), table: new Map() });
      continue;
    }
    const current = readings[readings.length - 1];
    if (current === undefined) continue;
    const cols = line.split(/\s+/);
    if (cols.length !== 5 || !cols.every((col) => /^\d+$/.test(col))) continue;
    const [pid, ppid, cpuTicks, workingSet] = cols.map(Number) as [number, number, number, number];
    if (pid <= 0) continue;
    const startedMs = ticksToMs(cols[4]!);
    current.table.set(pid, {
      ppid,
      cpuMs: cpuTicks / TICKS_PER_MS,
      memoryBytes: workingSet,
      ...(startedMs > 0 ? { startedMs } : {}),
    });
  }
  return readings;
}

/** Runs the script once and answers its output. */
export type PowerShellRunner = (script: string) => Promise<string>;

export const runPowerShell: PowerShellRunner = async (script) => {
  const root = process.env.SystemRoot ?? process.env.windir ?? "C:\\Windows";
  const powershell = path.win32.join(
    root,
    "System32",
    "WindowsPowerShell",
    "v1.0",
    "powershell.exe",
  );
  const { stdout } = await execFileAsync(
    powershell,
    ["-NoProfile", "-NonInteractive", "-Command", script],
    { timeout: 30_000, maxBuffer: 16 * 1024 * 1024, windowsHide: true },
  );
  return stdout;
};

/** The Windows sampler: one spawn, two readings. */
export function win32Sampler(run: PowerShellRunner = runPowerShell): ProcSampler {
  return {
    async read(pids, intervalMs) {
      const readings = parseWin32Readings(await run(win32Script(intervalMs)));
      const [first, second] = readings;
      if (first === undefined || second === undefined) {
        throw new Error(`expected two readings from PowerShell, got ${readings.length}`);
      }
      return {
        before: samplesFromTable(first.table, pids),
        after: samplesFromTable(second.table, pids),
        elapsedMs: second.atMs - first.atMs,
      };
    },
  };
}
