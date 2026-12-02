/**
 * The `StartupHooks` slot (runtime/startup-hooks.ts) itself: registration, run order,
 * blocking starts, stop order, and the stop/race semantics.
 *
 * - Hooks run by priority (lower first), ties in registration order — the six migrated
 *   domains' priorities reproduce the old hard-wired call order exactly.
 * - A blocking hook settles before the next one runs; the rest are fire-and-forget.
 * - A failing start never breaks the run: the slot logs and moves on.
 * - Stop hooks run once, in reverse start order, awaited — and only for hooks the run
 *   reached: a boot that failed before a hook's first pass never started it, and a stop
 *   that raced a still-running run closes what has started only. A stop in the same turn
 *   as the run leaves a queued start unfired and unstopped.
 *
 * The slot in a booted tree is the real platform's business (startup-boot.test.ts boots it
 * with a plugin module over the real platform); this file executes no module tree.
 */
import { describe, expect, it, vi } from "vitest";
import { StartupHooksProvider } from "../src/runtime/startup-hooks.js";

describe("StartupHooks order", () => {
  it("runs hooks by priority, ties in registration order", async () => {
    const slot = new StartupHooksProvider();
    const order: string[] = [];
    slot.onStart("late", () => order.push("late"), { priority: 1100 });
    slot.onStart("first", () => order.push("first"), { priority: 100 });
    slot.onStart("tied-a", () => order.push("tied-a"));
    slot.onStart("tied-b", () => order.push("tied-b"));
    await slot.run();
    expect(order).toEqual(["first", "tied-a", "tied-b", "late"]);
  });

  it("a blocking hook settles before the next one starts; the rest overlap", async () => {
    const slot = new StartupHooksProvider();
    const events: string[] = [];
    let releaseBlocking: (() => void) | null = null;
    const gate = new Promise<void>((resolve) => {
      releaseBlocking = resolve;
    });
    slot.onStart(
      "blocking",
      () => {
        events.push("blocking-started");
        return gate;
      },
      { priority: 100, blocking: true },
    );
    slot.onStart("after", () => events.push("after-started"), { priority: 200 });
    const run = slot.run();
    // Let microtasks turn: the blocking hook started, the next one has not.
    await new Promise<void>((resolve) => setTimeout(resolve, 10));
    expect(events).toEqual(["blocking-started"]);
    releaseBlocking!();
    await run;
    expect(events).toEqual(["blocking-started", "after-started"]);
  });

  it("a failing start is logged and the run continues", async () => {
    const slot = new StartupHooksProvider();
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const seen: string[] = [];
    slot.onStart("broken", () => {
      throw new Error("hook exploded");
    });
    slot.onStart("healthy", () => seen.push("healthy"));
    await slot.run();
    // The failure is a fire-and-forget pass's rejection: let its catch turn.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(seen).toEqual(["healthy"]);
    expect(log).toHaveBeenCalledWith(expect.stringContaining("'broken' failed: hook exploded"));
    log.mockRestore();
  });

  it("run is once: a second call changes nothing", async () => {
    const slot = new StartupHooksProvider();
    const start = vi.fn();
    slot.onStart("once", start);
    await slot.run();
    await slot.run();
    expect(start).toHaveBeenCalledOnce();
  });

  it("a stop that lands mid-run leaves the hooks it never reached unstopped", async () => {
    const slot = new StartupHooksProvider();
    const events: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    slot.onStart(
      "blocking",
      () => {
        events.push("blocking-started");
        return gate;
      },
      { priority: 100, blocking: true },
    );
    slot.onStart("later", () => events.push("later-started"), { priority: 200 });
    slot.onStop("later", () => events.push("later-stopped"));
    const run = slot.run();
    // The blocking hook started and hangs; the stop closes what has started only.
    await new Promise<void>((resolve) => setTimeout(resolve, 10));
    expect(events).toEqual(["blocking-started"]);
    const stopping = slot.stop();
    release();
    await Promise.all([run, stopping]);
    // "later" was never dispatched: its start never ran, and neither did its stop.
    expect(events).toEqual(["blocking-started"]);
  });

  it("a stop in the same turn as the run leaves a queued start unfired and unstopped", async () => {
    const slot = new StartupHooksProvider();
    const events: string[] = [];
    slot.onStart("queued", () => events.push("queued-started"));
    slot.onStop("queued", () => events.push("queued-stopped"));
    const run = slot.run();
    // The same turn: the queued start has not fired yet, so the hook never starts — and
    // never counts as started, so the stop has nothing to close for it either.
    await Promise.all([run, slot.stop()]);
    expect(events).toEqual([]);
  });

  it("a run that never happened stops nothing: a failed boot started no hook", async () => {
    const slot = new StartupHooksProvider();
    const stops: string[] = [];
    slot.onStart("a", () => undefined, { priority: 100 });
    slot.onStop("a", () => stops.push("a"));
    await slot.stop();
    expect(stops).toEqual([]);
  });

  it("onStop registered under a started name joins that hook; stop runs in reverse, awaited", async () => {
    const slot = new StartupHooksProvider();
    const events: string[] = [];
    slot.onStart("first", () => undefined, { priority: 100 });
    slot.onStart("second", () => undefined, { priority: 200 });
    slot.onStop("first", () => events.push("stop:first"));
    slot.onStop("second", () => events.push("stop:second"));
    await slot.run();
    await slot.stop();
    await slot.stop(); // once: the second call is handed back the first run's promise
    expect(events).toEqual(["stop:second", "stop:first"]);
  });

  it("a stop that throws is logged and the remaining stops still run", async () => {
    const slot = new StartupHooksProvider();
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const stops: string[] = [];
    slot.onStart("a", () => undefined, { priority: 100 });
    slot.onStart("b", () => undefined, { priority: 200 });
    slot.onStop("a", () => stops.push("a"));
    slot.onStop("b", () => {
      throw new Error("stop exploded");
    });
    await slot.run();
    await slot.stop();
    expect(stops).toEqual(["a"]);
    expect(log).toHaveBeenCalledWith(expect.stringContaining("'b' failed: stop exploded"));
    log.mockRestore();
  });

  it("an async stop is awaited: the run of the stops settles with its last callback", async () => {
    const slot = new StartupHooksProvider();
    const events: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    slot.onStart("a", () => undefined, { priority: 100 });
    slot.onStart("b", () => undefined, { priority: 200 });
    slot.onStop("b", () => events.push("stop:b"));
    slot.onStop("a", () => gate.then(() => events.push("stop:a")));
    await slot.run();
    let settled = false;
    const stopping = slot.stop().then(() => {
      settled = true;
    });
    await new Promise<void>((resolve) => setTimeout(resolve, 10));
    // The reverse run is underway; the async stop has not settled with it.
    expect(settled).toBe(false);
    expect(events).toEqual(["stop:b"]);
    release();
    await stopping;
    expect(settled).toBe(true);
    expect(events).toEqual(["stop:b", "stop:a"]);
  });
});
