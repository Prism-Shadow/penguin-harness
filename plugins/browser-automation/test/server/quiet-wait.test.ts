/**
 * The wait after an action: a quiet page is measured as soon as the page script says so; a tab
 * whose top frame started loading a new document is waited out and reported as a reload, without
 * measuring the old one; a frame inside the page loading changes nothing.
 */
import { describe, expect, it } from "vitest";
import type { BrowserDriver, EvaluateOutcome } from "../../src/server/driver.js";
import { NavigationWatch, waitQuiet } from "../../src/server/quiet-wait.js";

const TIMING = { quietMs: 250, capMs: 3_000, reloadWaitMs: 10_000 };

/** A driver whose page answers the quiet script with `quiet`, and records what it was asked. */
function fakeDriver(quiet: EvaluateOutcome = { value: { quiet: true, waitedMs: 250 } }) {
  const calls: string[] = [];
  const driver = {
    evaluateLibrary: async (_tab: number, code: string) => {
      calls.push(code.includes("MutationObserver") ? "quiet" : "evaluate");
      return quiet;
    },
    cdp: async (_tab: number, method: string) => {
      calls.push(method);
      return method === "Page.getFrameTree" ? { frameTree: { frame: { id: "top" } } } : {};
    },
    waitForLoad: async () => {
      calls.push("waitForLoad");
      return true;
    },
  } as unknown as BrowserDriver;
  return { driver, calls };
}

describe("the wait after an action", () => {
  it("measures a quiet page once the page says it is quiet", async () => {
    const { driver, calls } = fakeDriver();
    const watch = new NavigationWatch(driver, 1);
    expect(await waitQuiet(driver, 1, watch, TIMING)).toEqual({ reloaded: false });
    expect(calls).toEqual(["quiet"]);
  });

  it("waits out a navigation of the top frame instead of measuring the old page", async () => {
    const { driver, calls } = fakeDriver();
    const watch = new NavigationWatch(driver, 1);
    watch.onEvent("Page.frameStartedLoading", { frameId: "top" });
    expect(await waitQuiet(driver, 1, watch, TIMING)).toEqual({ reloaded: true });
    expect(calls).toEqual(["Page.getFrameTree", "waitForLoad"]);
  });

  it("does not count a frame inside the page loading, nor a load that already stopped", async () => {
    const { driver, calls } = fakeDriver();
    const watch = new NavigationWatch(driver, 1);
    watch.onEvent("Page.frameStartedLoading", { frameId: "ad-frame" });
    watch.onEvent("Page.frameStartedLoading", { frameId: "top" });
    watch.onEvent("Page.frameStoppedLoading", { frameId: "top" });
    expect(await waitQuiet(driver, 1, watch, TIMING)).toEqual({ reloaded: false });
    expect(calls.filter((c) => c === "waitForLoad")).toEqual([]);
  });

  it("reports a reload when the page went away under the quiet script", async () => {
    const { driver, calls } = fakeDriver({ reloaded: true });
    expect(await waitQuiet(driver, 1, null, TIMING)).toEqual({ reloaded: true });
    expect(calls).toEqual(["quiet", "waitForLoad"]);
  });

  it("measures the page as it is when the quiet script cannot answer", async () => {
    const { driver } = fakeDriver();
    (driver as unknown as { evaluateLibrary: () => Promise<never> }).evaluateLibrary = async () => {
      throw new Error("busy");
    };
    expect(await waitQuiet(driver, 1, null, TIMING)).toEqual({ reloaded: false });
  });
});
