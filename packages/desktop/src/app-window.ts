/**
 * Another window of this app on the App, opened by the shell for the command palette's New
 * Window.
 *
 * The request arrives over the server's message port (relayed from POST /api/desktop/window)
 * rather than as a window-open request from the page: the shell refuses those for the App
 * itself, since it cannot tell which frame asked (see classifyWindowOpen in util.ts). The
 * window it opens looks like the main one: no system title bar, the macOS material behind it and
 * the window bridge its page drives both with. It stays a subordinate one, like a detached
 * terminal: the hardening and the guard of a page-opened window, and no `<webview>` — the
 * built-in browser's tabs are guests of the main window alone, and the page does not offer the
 * built-in browser where the tag is missing. The main window stays the one that lists the shell's
 * downloads, hides to the tray, reloads after a crash and signs back in.
 */
import type { BrowserWindowConstructorOptions } from "electron";
import type { DesktopOpenWindowMessage } from "@prismshadow/penguin-library-setting/types";
import { SECOND_WINDOW_ARGUMENT, titleBarWindowOptions } from "./title-bar.js";
import { APP_WINDOW_OPTIONS } from "./util.js";
import { materialWindowOptions } from "./window-material.js";

/** Whether a frame off the port is the request to open a window. */
export function parseOpenWindowRequest(data: unknown): boolean {
  if (typeof data !== "object" || data === null) return false;
  return (data as Partial<DesktopOpenWindowMessage>).type === "desktop-open-window";
}

export interface AppWindowLook {
  iconPath: string | null;
  /** The preload's path: the window bridge (preload.ts). */
  preload: string;
  platform: NodeJS.Platform;
  /** The app's mode, in which the window is filled until its page paints. */
  dark: boolean;
  /** Where a page last had the centre of the top row (window-appearance.ts). */
  rowCenter?: number | undefined;
}

/**
 * The options of a window the shell opens on the App. The hardening is the page-opened window's
 * (openWindowFor in main.ts): no Node, no `<webview>`, and nothing that hides it for good. It is
 * hidden until its page has painted, as the main window is, or it would open as bare material.
 */
export function appWindowOptions(look: AppWindowLook): BrowserWindowConstructorOptions {
  return {
    ...(look.iconPath !== null ? { icon: look.iconPath } : {}),
    ...APP_WINDOW_OPTIONS,
    show: false,
    ...titleBarWindowOptions(look.platform, look.rowCenter),
    ...materialWindowOptions(look.platform, look.dark),
    webPreferences: {
      preload: look.preload,
      additionalArguments: [SECOND_WINDOW_ARGUMENT],
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false,
    },
  };
}

export interface AppWindowDeps<W> {
  /** The App's origin; null before the embedded server has one. */
  origin: string | null;
  options: BrowserWindowConstructorOptions;
  create(options: BrowserWindowConstructorOptions): W;
  /** The rules every window this app opens lives under (guardOpenedWindow in main.ts). */
  guard(window: W): void;
  load(window: W, url: string): Promise<void>;
  /** Calls back each time the window's page fails to load, with the network's reason. */
  whenFailed(window: W, then: (reason: string) => void): void;
  /** What the window shows then: a page that says so and loads the App again on Retry. */
  failedPage: string;
  /** Calls back at the page's first paint. */
  whenPainted(window: W, then: () => void): void;
  /** Puts the window on screen, unless it is there or gone. */
  show(window: W): void;
  log(line: string): void;
}

/** How long a window waits for its page to paint before it is shown as it is. */
export const SHOW_ANYWAY_MS = 5000;

/** Opens the window on the App's front page. Before boot has an origin there is nothing to show. */
export function openAppWindow<W>(deps: AppWindowDeps<W>): W | null {
  if (deps.origin === null) {
    deps.log("[shell] a window was asked for before the server was up");
    return null;
  }
  const window = deps.create(deps.options);
  deps.guard(window);
  // It waits hidden for its page's first paint, which may never come: the page fails, or nothing
  // answers. Shown once, so that no late event brings back a window that was put away.
  let waiting = true;
  const show = () => {
    if (!waiting) return;
    waiting = false;
    clearTimeout(patience);
    deps.show(window);
  };
  const patience = setTimeout(show, SHOW_ANYWAY_MS);
  deps.whenPainted(window, show);
  deps.whenFailed(window, (reason) => {
    deps.log(`[shell] the new window did not load: ${reason}`);
    void deps
      .load(window, deps.failedPage)
      .catch(() => {})
      .then(show);
  });
  // A failure has been told above by the time this rejects.
  deps.load(window, `${deps.origin}/`).catch(() => {});
  return window;
}
