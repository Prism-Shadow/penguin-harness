/**
 * macOS's reading: `ps -A -o pid=,ppid=,rss=,time=` parsed into a table, and the named pids'
 * subtrees summed from two such tables. The output below has the shape macOS's `ps` prints —
 * right-aligned columns, `time` as `mm:ss.cc` with unbounded minutes — and the runner and clock
 * are injected, so the suite runs on any host.
 */
import { describe, expect, it } from "vitest";
import { measureProcesses } from "../src/server/proc.js";
import { darwinSampler, parsePsTable, parsePsTime } from "../src/server/proc-darwin.js";

/** Two readings of the same machine, 200 ms apart: a shell (4821) running a test runner (4822). */
const FIRST = `    1     0  13584 123:45.67
  321     1   5120   0:01.23
 4821   321  12288   0:00.40
 4822  4821 204800   0:10.50
 4823  4822   8192   0:00.05
 9000     1  65536   2:00.00
`;
const SECOND = `    1     0  13584 123:45.68
  321     1   5120   0:01.23
 4821   321  12288   0:00.40
 4822  4821 206848   0:10.62
 4823  4822   8192   0:00.07
 9000     1  65536   2:00.20
`;

describe("parsePsTime", () => {
  it("reads macOS's minutes and hundredths, and procps's hours and days", () => {
    expect(parsePsTime("0:00.40")).toBe(400);
    expect(parsePsTime("123:45.67")).toBe((123 * 60 + 45.67) * 1000);
    expect(parsePsTime("01:02:03")).toBe(3723_000);
    expect(parsePsTime("2-01:00:00")).toBe((2 * 86_400 + 3600) * 1000);
  });

  it("answers null for what is not a time", () => {
    expect(parsePsTime("")).toBeNull();
    expect(parsePsTime("12")).toBeNull();
    expect(parsePsTime("ab:cd")).toBeNull();
  });
});

describe("parsePsTable", () => {
  it("reads each process's parent, resident memory and CPU time", () => {
    const table = parsePsTable(FIRST);
    expect(table.get(4822)).toEqual({ ppid: 4821, cpuMs: 10_500, memoryBytes: 204800 * 1024 });
    expect(table.size).toBe(6);
  });

  it("skips lines that are not four such columns", () => {
    const table = parsePsTable(
      "  PID  PPID   RSS      TIME\n garbage\n 12 1 x 0:00.01\n 13 1 4 0:00.01\n",
    );
    expect([...table.keys()]).toEqual([13]);
  });
});

describe("the macOS sampler", () => {
  it("measures a shell with its children, from one ps run per reading", async () => {
    const outputs = [FIRST, SECOND];
    let runs = 0;
    let t = 0;
    const sampler = darwinSampler(
      async () => outputs[runs++]!,
      () => (t += 200) - 200,
    );
    const measured = await measureProcesses([4821, 4242], { sampler, intervalMs: 1 });
    // 4821 + 4822 + 4823: (400 + 10620 + 70) − (400 + 10500 + 50) = 140 ms over 200 ms.
    expect(measured.get(4821)).toEqual({ cpu: 70, memory: (12288 + 206848 + 8192) * 1024 });
    // Not in the table: gone before it was read.
    expect(measured.get(4242)).toEqual({ cpu: null, memory: null });
    expect(runs).toBe(2);
  });

  it("does not run ps a second time when no named pid is alive", async () => {
    let runs = 0;
    const sampler = darwinSampler(async () => {
      runs += 1;
      return FIRST;
    });
    const measured = await measureProcesses([4242], { sampler, intervalMs: 1 });
    expect(measured.get(4242)).toEqual({ cpu: null, memory: null });
    expect(runs).toBe(1);
  });
});
