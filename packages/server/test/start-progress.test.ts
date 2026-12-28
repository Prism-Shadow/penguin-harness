/**
 * Start progress (src/start-progress.ts): what a server tells the process waiting for its port
 * announcement while it starts — a line per step and a heartbeat while the step lasts — and
 * nothing at all when nobody is waiting. With metrics explicitly enabled, report one
 * resource sample per step, including the last one even if cleanup calls done twice.
 * Desktop progress and diagnostic lines can share a pipe without confusing the two.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseStartProgressLine, startProgress, startProgressLine } from "../src/start-progress.js";

afterEach(() => {
  vi.useRealTimers();
});

describe("start progress", () => {
  it("reports opt-in per-step costs without heartbeats or duplicate samples", () => {
    vi.useFakeTimers();
    const lines: string[] = [];
    const progress = startProgress({
      enabled: false,
      metrics: true,
      write: (line) => lines.push(line),
      now: Date.now,
    });
    progress.step("load-plugins");
    vi.advanceTimersByTime(7020);
    progress.step("build-platform");
    vi.advanceTimersByTime(88);
    progress.done();
    progress.done();
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(
      /^\[startup\] step=load-plugins wallMs=7020 cpuMs=\d+ rssMiB=\d+ processPeakMiB=\d+$/,
    );
    expect(lines[1]).toContain("step=build-platform wallMs=88 ");
    expect(parseStartProgressLine(lines[0]!)).toBeNull();
  });

  it("names each step as it begins and repeats it, with its time, while it lasts", () => {
    vi.useFakeTimers();
    const lines: string[] = [];
    const progress = startProgress({ enabled: true, write: (l) => lines.push(l), now: Date.now });

    progress.step("migrate-data-root");
    vi.advanceTimersByTime(2_000);
    progress.step("build-platform");
    vi.advanceTimersByTime(11_000);
    progress.done();
    vi.advanceTimersByTime(20_000);

    expect(lines).toEqual([
      "[server] starting: migrate-data-root",
      "[server] starting: build-platform",
      "[server] starting: build-platform (5 s)",
      "[server] starting: build-platform (10 s)",
    ]);
  });

  it("distinguishes loading the server from waiting for a data root lock", () => {
    vi.useFakeTimers();
    const lines: string[] = [];
    const progress = startProgress({
      enabled: true,
      metrics: true,
      write: (line) => lines.push(line),
    });
    progress.step("check-lock");
    vi.advanceTimersByTime(15);
    progress.step("load-server");
    vi.advanceTimersByTime(5100);
    progress.done();
    expect(lines.map(parseStartProgressLine)).toEqual([
      "check-lock",
      null,
      "load-server",
      "load-server",
      null,
    ]);
    expect(lines[1]).toContain("step=check-lock wallMs=15 ");
    expect(lines[4]).toContain("step=load-server wallMs=5100 ");
  });

  it("says nothing when no one waits for the announcement", () => {
    vi.useFakeTimers();
    const lines: string[] = [];
    const progress = startProgress({ enabled: false, write: (l) => lines.push(l) });
    progress.step("seed-admin");
    vi.advanceTimersByTime(30_000);
    expect(lines).toEqual([]);
  });

  it("is read back as the step it reports, heartbeat or not", () => {
    expect(parseStartProgressLine(startProgressLine("seed-admin"))).toBe("seed-admin");
    expect(parseStartProgressLine(`${startProgressLine("seed-admin", 15_200)}\r`)).toBe(
      "seed-admin",
    );
    expect(parseStartProgressLine("[server] starting: something-else")).toBeNull();
    expect(parseStartProgressLine("penguin-server started: http://localhost:7365")).toBeNull();
  });
});
