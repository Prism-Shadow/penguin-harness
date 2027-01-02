/**
 * When the updater goes on the network by itself (src/updater.ts): choosing the feed reaches the
 * OSS mirror and GitHub, nothing of that may run while the app is launching, and none of it runs
 * at all while automatic checks are off. Electron and electron-updater are the edge, replaced here.
 *
 * - Given an updater wired at launch, while the window is not shown, the feed is not asked for
 *   and no check runs; a little after the window is shown, the feed is asked for.
 * - Given the window shown before the updater is wired, the schedule starts as it is wired.
 * - Given an app started into the tray (no window shown), nothing is asked for until ten
 *   minutes after launch, and then the schedule starts on its own.
 * - Given a window shown before those ten minutes, the schedule starts then, and the ten-minute
 *   mark does not start it a second time.
 * - Given automatic checks off — the switch, or PENGUIN_UPDATE_CHECK=off — a day passes without
 *   one request; a check the user asks for still goes out.
 * - Given the switch turned on again, a check runs at once; turned off, none follows, and the
 *   next start is off too. The environment's opt-out stays off whatever the switch is told.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const edge = vi.hoisted(() => {
  const fn = () => vi.fn();
  return {
    userData: "",
    fetch: fn(),
    updater: { on: fn(), setFeedURL: fn(), checkForUpdates: fn(), requestHeaders: null },
  };
});

vi.mock("electron", () => ({
  app: { isPackaged: true, getVersion: () => "0.2.17", getPath: () => edge.userData },
  dialog: { showMessageBox: vi.fn() },
  net: { fetch: edge.fetch },
  shell: { openExternal: vi.fn() },
}));

vi.mock("electron-updater", () => {
  // On Windows the module builds its own updater on NsisUpdater: it gets the same spies.
  class Updater {
    on = edge.updater.on;
    setFeedURL = edge.updater.setFeedURL;
    checkForUpdates = edge.updater.checkForUpdates;
  }
  return { default: { autoUpdater: edge.updater, NsisUpdater: Updater, AppUpdater: Updater } };
});

/** How long the schedule waits for a window before it starts on its own. */
const TEN_MINUTES = 10 * 60 * 1000;
/** Long enough after the window is shown for the first check to have started. */
const ONE_MINUTE = 60 * 1000;
const ONE_DAY = 24 * 60 * 60 * 1000;

/** Starts the updater module afresh; `keepData` is the next start of the same installation. */
async function updater({ keepData = false } = {}) {
  vi.resetModules();
  if (!keepData) edge.userData = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-updater-"));
  vi.useFakeTimers();
  // A packaged release on every platform: an AppImage on Linux, the OSS mirror as the source.
  vi.stubEnv("APPIMAGE", "/tmp/PenguinHarness.AppImage");
  vi.stubEnv("PENGUIN_UPDATE_SOURCE", "oss");
  vi.stubEnv("PENGUIN_UPDATE_FEED_URL", "");
  vi.stubEnv("PENGUIN_UPDATE_CHECK", process.env.PENGUIN_UPDATE_CHECK ?? "");
  edge.fetch.mockReset().mockRejectedValue(new Error("offline"));
  edge.updater.checkForUpdates.mockReset().mockResolvedValue(null);
  vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  return import("../src/updater.js");
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  fs.rmSync(edge.userData, { recursive: true, force: true });
});

describe("the automatic update schedule", () => {
  it("reaches nothing on the network until the main window is shown", async () => {
    const api = await updater();
    api.initUpdater(() => null);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(edge.fetch).not.toHaveBeenCalled();
    expect(edge.updater.checkForUpdates).not.toHaveBeenCalled();

    api.noteMainWindowShown();
    await vi.advanceTimersByTimeAsync(ONE_MINUTE);
    expect(edge.fetch).toHaveBeenCalled();
  });

  it("starts on its own ten minutes after launch when no window is shown", async () => {
    const api = await updater();
    api.initUpdater(() => null);
    await vi.advanceTimersByTimeAsync(TEN_MINUTES - 1);
    expect(edge.fetch).not.toHaveBeenCalled();
    expect(edge.updater.checkForUpdates).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(ONE_MINUTE);
    expect(edge.fetch).toHaveBeenCalledOnce();
  });

  it("starts once when the window is shown first, and not again at ten minutes", async () => {
    const api = await updater();
    api.initUpdater(() => null);
    await vi.advanceTimersByTimeAsync(60_000);
    api.noteMainWindowShown();
    await vi.advanceTimersByTimeAsync(TEN_MINUTES - 2 * 60_000);
    const asked = edge.fetch.mock.calls.length;
    expect(asked).toBeGreaterThan(0);

    await vi.advanceTimersByTimeAsync(2 * 60_000);
    expect(edge.fetch.mock.calls.length).toBe(asked);
  });

  it("starts as it is wired when the window was already shown", async () => {
    const api = await updater();
    api.noteMainWindowShown();
    api.initUpdater(() => null);
    await vi.advanceTimersByTimeAsync(ONE_MINUTE);
    expect(edge.fetch).toHaveBeenCalled();
  });
});

describe("automatic checks turned off", () => {
  const requests = () =>
    edge.fetch.mock.calls.length + edge.updater.checkForUpdates.mock.calls.length;

  /** An installation running with its window shown, the switch left off by an earlier run. */
  async function switchedOff() {
    const before = await updater();
    before.initUpdater(() => null);
    before.setAutoCheck(false);
    vi.clearAllTimers();
    const api = await updater({ keepData: true });
    api.initUpdater(() => null);
    api.noteMainWindowShown();
    return api;
  }

  it("leaves the network alone for a day, and still checks when the user asks", async () => {
    const api = await switchedOff();
    await vi.advanceTimersByTimeAsync(ONE_DAY);
    expect(requests()).toBe(0);
    expect(api.getUpdaterStatus()).toMatchObject({ autoCheck: "off", state: "idle" });

    api.handleUpdaterCommand("check");
    await vi.advanceTimersByTimeAsync(0);
    expect(requests()).toBeGreaterThan(0);
  });

  it("checks at once when turned on, and stops again when turned off", async () => {
    const api = await switchedOff();
    await vi.advanceTimersByTimeAsync(ONE_MINUTE);
    api.setAutoCheck(true);
    await vi.advanceTimersByTimeAsync(0);
    const atOnce = requests();
    expect(atOnce).toBeGreaterThan(0);

    api.setAutoCheck(false);
    await vi.advanceTimersByTimeAsync(ONE_DAY);
    expect(requests()).toBe(atOnce);
  });

  it("holds under PENGUIN_UPDATE_CHECK=off, whatever the switch is told", async () => {
    vi.stubEnv("PENGUIN_UPDATE_CHECK", "off");
    const api = await updater();
    api.initUpdater(() => null);
    api.noteMainWindowShown();
    api.setAutoCheck(true);
    await vi.advanceTimersByTimeAsync(ONE_DAY);
    expect(requests()).toBe(0);
    expect(api.getUpdaterStatus().autoCheck).toBe("off-by-env");
  });
});
