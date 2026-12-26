/**
 * The `AppInitializers` slot (runtime/app-initializers.ts): DI registration order, blocking
 * `onInit` initializers settling ahead of non-blocking `onReady` hooks, error isolation, and
 * once-only execution.
 */
import { describe, expect, it, vi } from "vitest";
import { AppInitializersProvider } from "../src/runtime/app-initializers.js";

describe("AppInitializers", () => {
  it("runs blocking onInit hooks first, then onReady hooks, preserving DI registration order", async () => {
    const slot = new AppInitializersProvider();
    const order: string[] = [];
    slot.onReady("ready-a", () => order.push("ready-a"));
    slot.onInit("init-a", () => order.push("init-a"));
    slot.onReady("ready-b", () => order.push("ready-b"));
    slot.onInit("init-b", () => order.push("init-b"));
    await slot.run();
    expect(order).toEqual(["init-a", "init-b", "ready-a", "ready-b"]);
  });

  it("awaits each onInit sequentially before firing onReady hooks", async () => {
    const slot = new AppInitializersProvider();
    const events: string[] = [];
    let releaseBlocking: (() => void) | null = null;
    const gate = new Promise<void>((resolve) => {
      releaseBlocking = resolve;
    });
    slot.onInit("blocking", () => {
      events.push("blocking-started");
      return gate;
    });
    slot.onReady("after", () => events.push("after-started"));
    const run = slot.run();
    // Let microtasks turn: the blocking initializer started, the ready hook has not.
    await new Promise<void>((resolve) => setTimeout(resolve, 10));
    expect(events).toEqual(["blocking-started"]);
    releaseBlocking!();
    await run;
    expect(events).toEqual(["blocking-started", "after-started"]);
  });

  it("logs a failing onInit or onReady and continues running the remaining hooks", async () => {
    const slot = new AppInitializersProvider();
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const seen: string[] = [];
    slot.onInit("broken-init", () => {
      throw new Error("init exploded");
    });
    slot.onInit("healthy-init", () => seen.push("healthy-init"));
    slot.onReady("broken-ready", () => {
      throw new Error("ready exploded");
    });
    slot.onReady("healthy-ready", () => seen.push("healthy-ready"));
    await slot.run();
    // Let fire-and-forget onReady catches turn.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(seen).toEqual(["healthy-init", "healthy-ready"]);
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining("'broken-init' failed: init exploded"),
    );
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining("'broken-ready' failed: ready exploded"),
    );
    log.mockRestore();
  });

  it("run is once: a second call is a no-op", async () => {
    const slot = new AppInitializersProvider();
    const init = vi.fn();
    const ready = vi.fn();
    slot.onInit("once-init", init);
    slot.onReady("once-ready", ready);
    await slot.run();
    await slot.run();
    expect(init).toHaveBeenCalledOnce();
    expect(ready).toHaveBeenCalledOnce();
  });
});
