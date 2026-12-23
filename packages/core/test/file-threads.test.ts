/**
 * The file tools' share of the process's file threads (tools/file-threads.ts), over operations
 * the test ends itself. "elsewhere" stands for the Session's helper process.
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

  /** Starts an operation that lasts until `end` is called for it; it answers where it ran. */
  const start = (name: string, signal?: AbortSignal): Promise<string> => {
    const done = new Promise<void>((resolve) => end.set(name, resolve));
    const run = onFileThread(
      async () => {
        begun.push(name);
        await done;
        return "thread";
      },
      async () => "elsewhere",
      signal,
    );
    run.catch(() => undefined);
    runs.push(run);
    return run;
  };
  const settle = () => vi.advanceTimersByTimeAsync(0);

  it("leaves one of the four free, and runs what comes on top in order", async () => {
    const all = ["a", "b", "c", "d", "e"].map((name) => start(name));
    await settle();
    expect(begun).toEqual(["a", "b", "c"]);
    end.get("b")!();
    await settle();
    expect(begun).toEqual(["a", "b", "c", "d"]);
    for (const name of ["a", "c", "d", "e"]) end.get(name)!();
    expect(await Promise.all(all)).toEqual(Array(5).fill("thread"));
  });

  it("waits as long as it takes behind operations that are slow but come to an end", async () => {
    start("stuck");
    start("stuck too");
    const slow = ["a", "b", "c", "d"].map((name) => start(name));
    for (const name of ["a", "b", "c", "d"]) {
      await vi.advanceTimersByTimeAsync(1_500);
      end.get(name)!();
    }
    expect(await Promise.all(slow)).toEqual(Array(4).fill("thread"));
  });

  it("sends work elsewhere while no thread comes back, new work at once, and takes it back after", async () => {
    for (const name of ["a", "b", "c"]) start(name);
    const waiting = start("d");
    await vi.advanceTimersByTimeAsync(LONG_MS);
    expect(await waiting).toBe("elsewhere");
    expect(await start("e")).toBe("elsewhere"); // No timer runs here: it did not wait
    end.get("a")!();
    await settle();
    const [next, afterIt] = [start("f"), start("g")];
    end.get("f")!();
    end.get("g")!();
    expect(await Promise.all([next, afterIt])).toEqual(["thread", "thread"]);
    expect(begun).toEqual(["a", "b", "c", "f", "g"]);
  });

  it("lets a stopped call go at once while it waits, and gives its turn to the next", async () => {
    for (const name of ["a", "b", "c"]) start(name);
    const stop = new AbortController();
    const stopped = start("stopped", stop.signal);
    const next = start("next");
    await settle();
    stop.abort();
    await expect(stopped).rejects.toMatchObject({ name: "AbortError" });
    end.get("a")!();
    end.get("next")!();
    expect(await next).toBe("thread");
    expect(begun).not.toContain("stopped");
  });

  it("begins nothing for a call that was stopped before", async () => {
    await expect(start("late", AbortSignal.abort())).rejects.toMatchObject({ name: "AbortError" });
    expect(begun).toEqual([]);
  });
});
