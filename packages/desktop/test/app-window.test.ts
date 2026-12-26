/**
 * The shell's half of New Window: the frame it reads off the port, and the window it opens.
 *
 * - Only the open-window frame is one; every other frame is left to the handlers after it.
 * - The window has no Node and no <webview>, and none of the options a page could hide it with.
 * - It looks like the main one: no system title bar, the macOS material behind it, and the window
 *   bridge, told that this is not the main window. It shows once its page has painted.
 * - A window whose page fails says so and offers to load it again, each time it fails.
 * - A window whose page fails, or never answers, is shown all the same, and shown once: what comes
 *   later must not bring back a window put away meanwhile.
 * - It is guarded before it loads, opens in its place, and loads the App's front page or the page it
 *   is given; before the server has an origin nothing is created.
 */
import { describe, expect, it, vi } from "vitest";
import {
  SHOW_ANYWAY_MS,
  appWindowOptions,
  openAppWindow,
  parseOpenWindowRequest,
} from "../src/app-window.js";
import { SECOND_WINDOW_ARGUMENT, titleBarWindowOptions } from "../src/title-bar.js";
import { materialWindowOptions } from "../src/window-material.js";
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

const LOOK = {
  iconPath: null,
  preload: "/app/dist/preload.cjs",
  platform: "darwin",
  dark: false,
} as const;

describe("appWindowOptions", () => {
  it("is as hardened as a window a page opens, and cannot be hidden", () => {
    const options = appWindowOptions({ ...LOOK, iconPath: "/icons/app.png" });
    expect(options.webPreferences).toEqual({
      preload: "/app/dist/preload.cjs",
      additionalArguments: [SECOND_WINDOW_ARGUMENT],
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
    expect(appWindowOptions(LOOK)).not.toHaveProperty("icon");
  });

  it.each(["darwin", "win32", "linux"] as const)("looks like the main window on %s", (platform) => {
    for (const dark of [false, true]) {
      expect(appWindowOptions({ ...LOOK, platform, dark })).toMatchObject({
        ...titleBarWindowOptions(platform),
        ...materialWindowOptions(platform, dark),
      });
    }
  });
});

describe("openAppWindow", () => {
  function deps(origin: string | null) {
    const calls: string[] = [];
    const painted: (() => void)[] = [];
    const failed: ((reason: string) => void)[] = [];
    return {
      calls,
      painted,
      failed,
      log: vi.fn(),
      deps: {
        origin,
        options: appWindowOptions(LOOK),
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
        failedPage: "data:text/html,failed",
        whenFailed: (_window: { id: number }, then: (reason: string) => void) => {
          failed.push(then);
        },
        whenPainted: (_window: { id: number }, then: () => void) => {
          painted.push(then);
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

  it("says that the page did not load, each time it does not, and shows the window", async () => {
    const { calls, failed, log, deps: d } = deps("http://127.0.0.1:4100");
    openAppWindow({ ...d, log });
    failed[0]?.("ERR_CONNECTION_REFUSED");
    await vi.waitFor(() => expect(calls).toContain("show"));
    expect(calls.slice(-2)).toEqual(["load data:text/html,failed", "show"]);
    expect(log).toHaveBeenCalledWith(expect.stringContaining("ERR_CONNECTION_REFUSED"));

    // Retry on that page failed too.
    failed[0]?.("ERR_CONNECTION_REFUSED");
    expect(calls.at(-1)).toBe("load data:text/html,failed");
    expect(calls.filter((call) => call === "show")).toHaveLength(1);
  });

  it("shows a window whose page never answers, and shows it once", () => {
    vi.useFakeTimers();
    try {
      const { calls, painted, log, deps: d } = deps("http://127.0.0.1:4100");
      const shown = () => calls.filter((call) => call === "show").length;
      openAppWindow({ ...d, load: () => new Promise<void>(() => {}), log });
      vi.advanceTimersByTime(SHOW_ANYWAY_MS - 1);
      expect(shown()).toBe(0);
      vi.advanceTimersByTime(1);
      expect(shown()).toBe(1);
      painted.forEach((then) => then());
      expect(shown()).toBe(1);

      openAppWindow({ ...d, log });
      painted.at(-1)?.();
      expect(shown()).toBe(2);
      vi.advanceTimersByTime(SHOW_ANYWAY_MS * 2);
      expect(shown()).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("opens nothing before the server has an origin", () => {
    const { calls, log, deps: d } = deps(null);
    expect(openAppWindow({ ...d, log })).toBeNull();
    expect(calls).toEqual([]);
    expect(log).toHaveBeenCalledOnce();
  });
});
