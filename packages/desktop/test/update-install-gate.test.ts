/**
 * Every install goes through the install gate (src/updater.ts): the files are not replaced
 * until the app has closed its windows and stopped every process of the installation (#2126).
 * Electron and electron-updater are the edge, replaced here.
 *
 * - Given a downloaded update, when the page asks to install, the gate runs before
 *   quitAndInstall, and quitAndInstall runs once it passes.
 * - Given a gate that calls the install off (unsaved edits kept, a process that would not
 *   stop), quitAndInstall never runs and the page's restart settles on a fresh status.
 * - Given a passed gate and an install that then fails, the app is brought back.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

const edge = vi.hoisted(() => {
  const handlers = new Map<string, (arg?: unknown) => void>();
  const order: string[] = [];
  return {
    handlers,
    order,
    updater: {
      on: vi.fn((event: string, handler: (arg?: unknown) => void) => {
        handlers.set(event, handler);
      }),
      setFeedURL: vi.fn(),
      checkForUpdates: vi.fn(),
      quitAndInstall: vi.fn(() => {
        order.push("quitAndInstall");
      }),
    },
  };
});

vi.mock("electron", () => ({
  app: { isPackaged: true, getVersion: () => "0.2.21" },
  dialog: { showMessageBox: vi.fn().mockResolvedValue({ response: 1 }) },
  net: { fetch: vi.fn().mockRejectedValue(new Error("offline")) },
  shell: { openExternal: vi.fn() },
}));

vi.mock("electron-updater", () => {
  class Updater {
    on = edge.updater.on;
    setFeedURL = edge.updater.setFeedURL;
    checkForUpdates = edge.updater.checkForUpdates;
    quitAndInstall = edge.updater.quitAndInstall;
  }
  return { default: { autoUpdater: edge.updater, NsisUpdater: Updater, AppUpdater: Updater } };
});

async function downloaded() {
  vi.resetModules();
  edge.handlers.clear();
  edge.order.length = 0;
  edge.updater.quitAndInstall.mockClear();
  vi.stubEnv("APPIMAGE", "/tmp/PenguinHarness.AppImage");
  vi.stubEnv("PENGUIN_UPDATE_FEED_URL", "https://updates.example/");
  vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  const api = await import("../src/updater.js");
  api.initUpdater(() => null);
  edge.handlers.get("update-downloaded")?.({ version: "0.2.22" });
  return api;
}

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await Promise.resolve();
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("installing a downloaded update", () => {
  it("runs the gate before replacing the app, and replaces it once the gate passes", async () => {
    const api = await downloaded();
    api.setInstallGate({
      prepare: async () => {
        edge.order.push("gate");
        return true;
      },
      restore: () => edge.order.push("restore"),
    });
    api.handleUpdaterCommand("install");
    await settle();
    expect(edge.order).toEqual(["gate", "quitAndInstall"]);
  });

  it("never replaces the app when the gate calls the install off", async () => {
    const api = await downloaded();
    api.setInstallGate({ prepare: async () => false, restore: () => edge.order.push("restore") });
    const seqs: (number | undefined)[] = [];
    api.onUpdaterStatus((status) => seqs.push(status.seq));
    api.handleUpdaterCommand("install");
    await settle();
    expect(edge.updater.quitAndInstall).not.toHaveBeenCalled();
    // The page's armed restart hears back rather than waiting out its timeout.
    expect(seqs.length).toBeGreaterThan(0);
    expect(api.getUpdaterStatus().state).toBe("downloaded");
  });

  it("brings the app back when the install fails after the gate passed", async () => {
    const api = await downloaded();
    edge.updater.quitAndInstall.mockImplementationOnce(() => {
      throw new Error("the installer could not start");
    });
    api.setInstallGate({ prepare: async () => true, restore: () => edge.order.push("restore") });
    api.handleUpdaterCommand("install");
    await settle();
    expect(edge.order).toEqual(["restore"]);
  });

  it("brings the app back when an async updater error fires after the gate passed", async () => {
    const api = await downloaded();
    api.setInstallGate({ prepare: async () => true, restore: () => edge.order.push("restore") });
    const seqs: (number | undefined)[] = [];
    api.onUpdaterStatus((status) => seqs.push(status.seq));
    api.handleUpdaterCommand("install");
    await settle();
    expect(edge.order).toEqual(["quitAndInstall"]);
    // Simulate an async launch error (such as UAC decline or antivirus lock on Windows).
    edge.handlers.get("error")?.(new Error("spawn EACCES"));
    expect(edge.order).toEqual(["quitAndInstall", "restore"]);
    expect(seqs.length).toBeGreaterThan(0);
    expect(api.getUpdaterStatus().state).toBe("downloaded");
  });
});
