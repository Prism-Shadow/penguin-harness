/**
 * Windows's reading: one PowerShell run prints two stamped readings of `Win32_Process`, parsed
 * here into tables and per-pid figures. The output below has the shape the script prints (a
 * `T <ticks>` stamp, then `pid ppid cpu100ns workingSet created` rows, CRLF line ends); the runner
 * is injected, so the suite runs on any host.
 */
import { describe, expect, it } from "vitest";
import { measureProcesses } from "../src/server/proc.js";
import { parseWin32Readings, win32Sampler, win32Script } from "../src/server/proc-win32.js";

/** 100 ns ticks as PowerShell prints them: a 200 ms gap between the stamps. */
const T0 = "639000000000000000";
const T1 = "639000000002000000";
/** Creation times (100 ns since 1601): the shell, then its child; 7000 was started earlier. */
const SHELL = "133800000000000000";
const CHILD = "133800000010000000";
const EARLIER = "133799999990000000";

const OUTPUT = [
  `T ${T0}`,
  `4 0 1000000000 12288 0`,
  `5120 4 4000000 10485760 ${SHELL}`,
  `5200 5120 100000000 209715200 ${CHILD}`,
  // A stale ParentProcessId: 7000 names the shell's pid but started before it.
  `7000 5120 900000000 52428800 ${EARLIER}`,
  `T ${T1}`,
  `4 0 1000000000 12288 0`,
  `5120 4 4000000 10485760 ${SHELL}`,
  `5200 5120 101500000 211812352 ${CHILD}`,
  `7000 5120 990000000 52428800 ${EARLIER}`,
  "",
].join("\r\n");

describe("parseWin32Readings", () => {
  it("reads two stamped tables", () => {
    const readings = parseWin32Readings(OUTPUT);
    expect(readings).toHaveLength(2);
    expect(readings[1]!.atMs - readings[0]!.atMs).toBe(200);
    expect(readings[0]!.table.get(5200)).toEqual({
      ppid: 5120,
      cpuMs: 10_000,
      memoryBytes: 209715200,
      startedMs: 13380000001000,
    });
    // The System process carries no creation time.
    expect(readings[0]!.table.get(4)).not.toHaveProperty("startedMs");
  });

  it("skips rows before the first stamp and rows that are not five numbers", () => {
    const readings = parseWin32Readings(`5 1 2 3 4\r\nT 10\r\nnot a row\r\n6 1 2 3 4\r\n`);
    expect(readings).toHaveLength(1);
    expect([...readings[0]!.table.keys()]).toEqual([6]);
  });
});

describe("the Windows sampler", () => {
  it("measures a shell with its child from one PowerShell run, leaving out a reused parent pid", async () => {
    const scripts: string[] = [];
    const sampler = win32Sampler(async (script) => {
      scripts.push(script);
      return OUTPUT;
    });
    const measured = await measureProcesses([5120], { sampler, intervalMs: 200 });
    // 5120 + 5200 (not 7000): 150 ms of CPU over 200 ms.
    expect(measured.get(5120)).toEqual({ cpu: 75, memory: 10485760 + 211812352 });
    expect(scripts).toHaveLength(1);
    expect(scripts[0]).toContain("Start-Sleep -Milliseconds 200");
  });

  it("fails the reading, not the tree, when PowerShell prints less than two readings", async () => {
    const errors: unknown[] = [];
    const sampler = win32Sampler(async () => `T ${T0}\r\n5120 4 1 2 3\r\n`);
    const measured = await measureProcesses([5120], { sampler, onError: (e) => errors.push(e) });
    expect(measured.get(5120)).toEqual({ cpu: null, memory: null });
    expect(errors).toHaveLength(1);
  });

  it("asks for a whole number of milliseconds", () => {
    expect(win32Script(199.6)).toContain("Start-Sleep -Milliseconds 200;");
  });
});
