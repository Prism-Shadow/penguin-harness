/**
 * Another window of this app on the App, opened by the shell: on the front page for New Window, on
 * a conversation for its "Open in a new window".
 *
 * New Window is the macOS menu bar's, or the command palette's, whose request arrives over the
 * server's message port (relayed from POST /api/desktop/window). A conversation arrives as a
 * window-open request from the page, of which the shell takes the address alone: it cannot tell
 * which frame asked, so it refuses the page a window of its own and opens this one instead (see
 * classifyWindowOpen in util.ts). A conversation has one such window; asked for again, that one
 * comes forward.
 *
 * The window is a subordinate one, like a detached terminal: the same options a page-opened
 * window gets, the same guard, and no `<webview>` — the built-in browser's tabs are guests of
 * the main window alone, and the page does not offer the built-in browser where the tag is
 * missing. Its one preload is the application menu's bridge (menu-preload.ts), so an entry of the
 * menu bar acts on this window while it is in front. The main window stays the one that hides to
 * the tray, reloads after a crash and signs back in.
 */
import type { BrowserWindowConstructorOptions } from "electron";
import type { DesktopOpenWindowMessage } from "@prismshadow/penguin-library-setting/types";
import { APP_MIN_SIZE, APP_WINDOW_OPTIONS } from "./util.js";

/** Whether a frame off the port is the request to open a window. */
export function parseOpenWindowRequest(data: unknown): boolean {
  if (typeof data !== "object" || data === null) return false;
  return (data as Partial<DesktopOpenWindowMessage>).type === "desktop-open-window";
}

/**
 * The options of a window the shell opens on the App. The hardening is the page-opened
 * window's (openWindowFor in main.ts): no Node, no `<webview>`, and nothing that hides it.
 */
export function appWindowOptions(
  iconPath: string | null,
  preload: string,
): BrowserWindowConstructorOptions {
  return {
    ...(iconPath !== null ? { icon: iconPath } : {}),
    webPreferences: {
      preload,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false,
    },
    ...APP_WINDOW_OPTIONS,
    minWidth: APP_MIN_SIZE.width,
    minHeight: APP_MIN_SIZE.height,
  };
}

export interface AppWindowDeps<W> {
  /** The App's origin; null before the embedded server has one. */
  origin: string | null;
  iconPath: string | null;
  /** The menu bridge's preload, by its absolute path. */
  preload: string;
  create(options: BrowserWindowConstructorOptions): W;
  /** The rules every window this app opens lives under (guardOpenedWindow in main.ts). */
  guard(window: W): void;
  load(window: W, url: string): Promise<void>;
  log(line: string): void;
}

/**
 * Opens the window on a page of the App, its front page by default. Before boot has an origin
 * there is nothing to show.
 */
export function openAppWindow<W>(deps: AppWindowDeps<W>, page = "/"): W | null {
  if (deps.origin === null) {
    deps.log("[shell] a window was asked for before the server was up");
    return null;
  }
  const window = deps.create(appWindowOptions(deps.iconPath, deps.preload));
  deps.guard(window);
  deps.load(window, `${deps.origin}${page}`).catch((err: unknown) => {
    deps.log(`[shell] the new window did not load: ${String(err)}`);
  });
  return window;
}
