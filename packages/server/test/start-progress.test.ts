/**
 * Start progress (src/start-progress.ts): what a server tells the process waiting for its port
 * announcement while it starts — a line per step and a heartbeat while the step lasts — and
 * nothing at all when nobody is waiting.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseStartProgressLine, startProgress, startProgressLine } from "../src/start-progress.js";

afterEach(() => {
  vi.useRealTimers();
});

describe("start progress", () => {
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
