/**
 * The `StartupHooks` slot (runtime/startup-hooks.ts) itself: registration order (which follows
 * the kernel's DI topological order), blocking initializers ahead of non-blocking ready hooks,
 * stop order, and stop/race semantics.
 */
import { describe, expect, it, vi } from "vitest";
import { StartupHooksProvider } from "../src/runtime/startup-hooks.js";

describe("StartupHooks order", () => {
  it("runs blocking initializers first, then ready hooks, preserving DI registration order", async () => {
    const slot = new StartupHooksProvider();
    const order: string[] = [];
    slot.onStart("ready-a", () => order.push("ready-a"));
    slot.onStart("init-a", () => order.push("init-a"), { blocking: true });
    slot.onStart("ready-b", () => order.push("ready-b"));
    slot.onStart("init-b", () => order.push("init-b"), { blocking: true });
    await slot.run();
    expect(order).toEqual(["init-a", "init-b", "ready-a", "ready-b"]);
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
      { blocking: true },
    );
    slot.onStart("after", () => events.push("after-started"));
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
      { blocking: true },
    );
    slot.onStart("later", () => events.push("later-started"));
    slot.onStop("later", () => events.push("later-stopped"));
    const run = slot.run();
    await new Promise<void>((resolve) => setTimeout(resolve, 10));
    // Stop lands while `blocking` is still pending: `later` never starts, and never stops.
    const stop = slot.stop();
    release();
    await Promise.all([run, stop]);
    expect(events).toEqual(["blocking-started"]);
  });

  it("a stop in the same turn as run leaves a queued non-blocking start unfired and unstopped", async () => {
    const slot = new StartupHooksProvider();
    const events: string[] = [];
    slot.onStart("queued", () => events.push("queued-started"));
    slot.onStop("queued", () => events.push("queued-stopped"));
    const run = slot.run();
    await slot.stop();
    await run;
    expect(events).toEqual([]);
  });

  it("stop without run closes nothing", async () => {
    const slot = new StartupHooksProvider();
    const stops: string[] = [];
    slot.onStart("a", () => undefined);
    slot.onStop("a", () => stops.push("a"));
    await slot.stop();
    expect(stops).toEqual([]);
  });

  it("onStop registered under a started name joins that hook; stop runs in reverse, awaited", async () => {
    const slot = new StartupHooksProvider();
    const events: string[] = [];
    slot.onStart("first", () => undefined);
    slot.onStart("second", () => undefined);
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
    slot.onStart("a", () => undefined);
    slot.onStart("b", () => undefined);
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
    slot.onStart("a", () => undefined);
    slot.onStart("b", () => undefined);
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
