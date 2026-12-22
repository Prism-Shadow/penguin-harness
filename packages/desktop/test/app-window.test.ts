/**
 * The shell's half of New Window: the frame it reads off the port, and the window it opens.
 *
 * - Only the open-window frame is one; every other frame is left to the handlers after it.
 * - The window has no Node and no <webview>, and none of the options a page could hide it with. The
 *   one preload it runs is the one it is given.
 * - It is guarded before it loads, and loads the App's front page or the page it is given; before
 *   the server has an origin nothing is created.
 * - It opens in its place, out of sight, and shows once its page has painted, or when that page
 *   could not be loaded.
 */
import { describe, expect, it, vi } from "vitest";
import { appWindowOptions, openAppWindow, parseOpenWindowRequest } from "../src/app-window.js";
import { APP_WINDOW_OPTIONS } from "../src/util.js";

describe("parseOpenWindowRequest", () => {
  it("recognizes the open-window frame and nothing else", () => {
    expect(parseOpenWindowRequest({ type: "desktop-open-window" })).toBe(true);
    for (const frame of [
      null,
      undefined,
      "desktop-open-window",
      {},
      { type: "desktop-open-privacy-settings", pane: "files" },
      { type: "desktop-tray-command", showTrayIcon: true },
    ]) {
      expect(parseOpenWindowRequest(frame), JSON.stringify(frame)).toBe(false);
    }
  });
});

describe("appWindowOptions", () => {
  it("is as hardened as a window a page opens, and cannot be hidden", () => {
    const options = appWindowOptions("/icons/app.png", "/app/second-window-preload.cjs");
    expect(options.webPreferences).toEqual({
      preload: "/app/second-window-preload.cjs",
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false,
    });
    // The App needs more room than a preview does, so its smallest size is its own.
    const { minWidth, minHeight } = options;
    expect(options).toMatchObject({ ...APP_WINDOW_OPTIONS, minWidth, minHeight, show: false });
    expect(minWidth).toBeGreaterThan(APP_WINDOW_OPTIONS.minWidth);
    expect(minHeight).toBeGreaterThan(APP_WINDOW_OPTIONS.minHeight);
    expect(options.icon).toBe("/icons/app.png");
    expect(appWindowOptions(null, "/app/second-window-preload.cjs")).not.toHaveProperty("icon");
  });
});

describe("openAppWindow", () => {
  function deps(origin: string | null) {
    const calls: string[] = [];
    const paint: { now?: () => void } = {};
    return {
      calls,
      paint,
      log: vi.fn(),
      deps: {
        origin,
        iconPath: null,
        preload: "/app/second-window-preload.cjs",
        create: () => {
          calls.push("create");
          return { id: 1 };
        },
        guard: () => {
          calls.push("guard");
        },
        place: () => {
          calls.push("place");
        },
        painted: (_window: { id: number }, show: () => void) => {
          paint.now = show;
        },
        show: () => {
          calls.push("show");
        },
        load: (_window: { id: number }, url: string) => {
          calls.push(`load ${url}`);
          return Promise.resolve();
        },
      },
    };
  }

  it("guards the window and puts it in its place, then loads the front page", () => {
    const { calls, log, deps: d } = deps("http://127.0.0.1:4100");
    expect(openAppWindow({ ...d, log })).toEqual({ id: 1 });
    expect(calls).toEqual(["create", "guard", "place", "load http://127.0.0.1:4100/"]);
    expect(log).not.toHaveBeenCalled();
  });

  it("loads the page it is given in place of the front page", () => {
    const { calls, log, deps: d } = deps("http://127.0.0.1:4100");
    openAppWindow({ ...d, log }, "/chat/session-1");
    expect(calls.at(-1)).toBe("load http://127.0.0.1:4100/chat/session-1");
  });

  it("opens nothing before the server has an origin", () => {
    const { calls, log, deps: d } = deps(null);
    expect(openAppWindow({ ...d, log })).toBeNull();
    expect(calls).toEqual([]);
    expect(log).toHaveBeenCalledOnce();
  });

  it("shows the window once its page has painted, and not before", () => {
    const { calls, paint, log, deps: d } = deps("http://127.0.0.1:4100");
    openAppWindow({ ...d, log });
    expect(appWindowOptions(null, d.preload).show).toBe(false);
    expect(calls).not.toContain("show");
    paint.now?.();
    expect(calls.at(-1)).toBe("show");
  });

  it("logs a window that does not load, and shows it once all the same", async () => {
    const { calls, paint, log, deps: d } = deps("http://127.0.0.1:4100");
    openAppWindow({ ...d, load: () => Promise.reject(new Error("ERR_FAILED")), log });
    await Promise.resolve();
    await Promise.resolve();
    expect(log).toHaveBeenCalledWith(expect.stringContaining("ERR_FAILED"));
    paint.now?.();
    expect(calls.filter((call) => call === "show")).toHaveLength(1);
  });
});
