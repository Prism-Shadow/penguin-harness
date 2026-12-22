/**
 * The file tools' share of the process's file threads (tools/file-threads.ts), over operations
 * the test ends itself.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { onFileThread } from "../src/environment/tools/file-threads.js";

const LONG_MS = 60_000;

describe("the file tools' share of the file threads", () => {
  let begun: string[];
  let end: Map<string, () => void>;
  let runs: Array<Promise<unknown>>;

  beforeEach(() => {
    vi.useFakeTimers();
    begun = [];
    end = new Map();
    runs = [];
  });
  afterEach(async () => {
    for (const release of end.values()) release();
    await Promise.allSettled(runs);
    vi.useRealTimers();
  });

  /** Starts an operation that lasts until `end` is called for it. */
  const start = (name: string): Promise<string> => {
    const done = new Promise<void>((resolve) => end.set(name, resolve));
    const run = onFileThread(async () => {
      begun.push(name);
      await done;
      return name;
    });
    run.catch(() => undefined);
    runs.push(run);
    return run;
  };

  it("runs a few operations at once and the others after them, in order", async () => {
    const all = ["a", "b", "c", "d"].map(start);
    await vi.advanceTimersByTimeAsync(0);
    expect(begun).toEqual(["a", "b"]);
    end.get("b")!();
    await vi.advanceTimersByTimeAsync(0);
    expect(begun).toEqual(["a", "b", "c"]);
    for (const name of ["a", "c", "d"]) end.get(name)!();
    expect(await Promise.all(all)).toEqual(["a", "b", "c", "d"]);
  });

  it("waits as long as it takes behind operations that are slow but come to an end", async () => {
    start("stuck");
    const slow = ["a", "b", "c", "d"].map(start);
    for (const name of ["a", "b", "c", "d"]) {
      await vi.advanceTimersByTimeAsync(20_000);
      end.get(name)!();
    }
    expect(await Promise.all(slow)).toEqual(["a", "b", "c", "d"]);
  });

  it("fails what waits behind a dead disk, and new operations at once, until it answers", async () => {
    start("a");
    start("b");
    const waiting = expect(start("c")).rejects.toThrow(/file tools are blocked/);
    await vi.advanceTimersByTimeAsync(LONG_MS);
    await waiting;
    await expect(start("d")).rejects.toThrow(/file tools are blocked/);
    end.get("a")!();
    await vi.advanceTimersByTimeAsync(0);
    const after = start("e");
    end.get("e")!();
    expect(await after).toBe("e");
    expect(begun).toEqual(["a", "b", "e"]);
  });
});
