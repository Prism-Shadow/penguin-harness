/**
 * The order of the update's "stop everything" step (src/install-gate.ts), over fake windows, a
 * fake own server and a fake drain (the drain itself: update-drain.test.ts).
 *
 * - Given windows that close, the app's own server is stopped, then every other process of the
 *   installation, and only then is the install ready.
 * - Given a window with unsaved edits whose user keeps editing, the whole update is called off
 *   and nothing at all has been stopped.
 * - Given a window that never closes, the update is called off after the bound, with nothing
 *   stopped.
 * - Given a process that will not stop, the user is shown which one and the install is not
 *   ready.
 */
import { describe, expect, it } from "vitest";
import { prepareInstall, WINDOW_CLOSE_TIMEOUT_MS } from "../src/install-gate.js";
import type { InstallGateDeps } from "../src/install-gate.js";
import type { Blocker, DrainResult } from "../src/update-drain.js";

const BLOCKER: Blocker = {
  pid: 777,
  command: "/Applications/PenguinHarness.app/Contents/MacOS/PenguinHarness cli/index.js server",
  ppid: 1,
  parentCommand: "/sbin/launchd",
  reason: "respawned",
};

function gate(opts: {
  windows?: number;
  /** The poll on which the windows have all closed (each poll is one sleep). */
  closedAfterPolls?: number;
  keepsEditingAfterPolls?: number;
  drain?: DrainResult;
}) {
  let now = 0;
  let polls = 0;
  const steps: string[] = [];
  const shown: Blocker[][] = [];
  const deps: InstallGateDeps = {
    closeWindows: () => steps.push("close windows"),
    openWindows: () =>
      opts.closedAfterPolls !== undefined && polls >= opts.closedAfterPolls
        ? 0
        : (opts.windows ?? 1),
    keptEditing: () =>
      opts.keepsEditingAfterPolls !== undefined && polls >= opts.keepsEditingAfterPolls,
    stopOwnServer: async () => {
      steps.push("stop own server");
    },
    drain: async () => {
      steps.push("drain");
      return opts.drain ?? { ok: true, stopped: [] };
    },
    showBlocked: (blockers) => shown.push(blockers),
    now: () => now,
    sleep: async (ms) => {
      now += ms;
      polls += 1;
    },
    log: () => {},
  };
  return { deps, steps, shown, elapsed: () => now };
}

describe("preparing an install", () => {
  it("closes the windows, stops the app's own server, then the rest of the installation", async () => {
    const g = gate({ windows: 2, closedAfterPolls: 3 });
    expect(await prepareInstall(g.deps)).toBe("ready");
    expect(g.steps).toEqual(["close windows", "stop own server", "drain"]);
  });

  it("calls everything off when a window keeps its unsaved edits, stopping nothing", async () => {
    const g = gate({ keepsEditingAfterPolls: 2 });
    expect(await prepareInstall(g.deps)).toBe("cancelled");
    expect(g.steps).toEqual(["close windows"]);
  });

  it("calls everything off when a window never closes, after the bound", async () => {
    const g = gate({});
    expect(await prepareInstall(g.deps)).toBe("cancelled");
    expect(g.steps).toEqual(["close windows"]);
    expect(g.elapsed()).toBeGreaterThanOrEqual(WINDOW_CLOSE_TIMEOUT_MS);
  });

  it("shows which process would not stop and does not install", async () => {
    const g = gate({
      closedAfterPolls: 0,
      drain: { ok: false, stopped: [], blockers: [BLOCKER] },
    });
    expect(await prepareInstall(g.deps)).toBe("blocked");
    expect(g.shown).toEqual([[BLOCKER]]);
  });
});
