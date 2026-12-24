/**
 * The start window (its page and words: start-window-page.ts): stands in for the main window
 * while the server this shell started gets ready, and explains a start that failed, offering
 * Retry. It replaces the error box a failed start used to end in — a bare stack trace with no
 * way back but relaunching the app (#2194).
 *
 * The window is created at once and shown only after `showAfterMs`, so an ordinary start, done
 * in a second or two, never flashes it; a failure shows it at once. Closing it is quitting: the
 * app has nothing else on screen yet.
 *
 * A plain browser window like every other: no Node, no preload. Its buttons are navigations to
 * `penguin-start:<command>`, cancelled and answered here.
 */
import fs from "node:fs";
import { BrowserWindow, nativeTheme } from "electron";
import type { StartStep } from "@prismshadow/penguin-server/start-progress";
import type { ServerStartFailure } from "./start-failure.js";
import {
  failedView,
  htmlUrl,
  parseStartWindowCommand,
  startingView,
  startWindowHtml,
} from "./start-window-page.js";
import type { StartWindowView } from "./start-window-page.js";
import type { TrayLocale } from "./tray-menu.js";
import { WINDOW_FILL } from "./window-material.js";

export interface StartWindow {
  /** The server reported another step. */
  step(step: StartStep): void;
  /**
   * Shows why the start failed and waits for the answer: `retry` (the window goes back to its
   * starting view for the next attempt) or `quit` (also what closing the window says).
   */
  fail(failure: ServerStartFailure): Promise<"retry" | "quit">;
  /** The main window is up, or the app is leaving: the start window goes. */
  close(): void;
}

export interface StartWindowOptions {
  appName: string;
  locale: TrayLocale;
  /** The window icon, where the platform uses one (app-icon.ts). */
  iconPath: string | null;
  /** The app icon (PNG) the page shows, when there is one. */
  pageIconPath: string | null;
  /** The desktop log, which the failure names and Open Log opens; null when there is none. */
  logFile: string | null;
  openLog: () => void;
  /** Quit, asked from the starting view (its link, or closing the window). */
  quit: () => void;
  showAfterMs: number;
}

const STARTING_SIZE = { width: 460, height: 320 };
/** A failure with log lines to read is larger, and resizable down to the minimum. */
const FAILED_SIZE = { width: 680, height: 540 };
const FAILED_MIN = { width: 520, height: 400 };
/** Without them there is a sentence or two: no larger than those and the buttons. */
const FAILED_BARE_SIZE = { width: 520, height: 260 };

function iconDataUrl(iconPath: string | null): string | null {
  if (iconPath === null) return null;
  try {
    return `data:image/png;base64,${fs.readFileSync(iconPath).toString("base64")}`;
  } catch {
    return null;
  }
}

export function openStartWindow(opts: StartWindowOptions): StartWindow {
  const win = new BrowserWindow({
    ...STARTING_SIZE,
    show: false,
    title: opts.appName,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    // The page's own background, so the window does not flash white in a dark theme.
    backgroundColor: WINDOW_FILL[nativeTheme.shouldUseDarkColors ? "dark" : "light"],
    ...(opts.iconPath !== null ? { icon: opts.iconPath } : {}),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  // Windows and Linux would draw the application menu in this small window; macOS keeps its bar.
  win.removeMenu();

  let view: StartWindowView = startingView({
    locale: opts.locale,
    appName: opts.appName,
    step: null,
    startedAt: Date.now(),
  });
  let loaded = false;
  let answer: ((choice: "retry" | "quit") => void) | null = null;
  let closed = false;

  const render = () => {
    if (!loaded || win.isDestroyed()) return;
    void win.webContents
      .executeJavaScript(`window.render(${JSON.stringify(view)})`)
      .catch(() => {});
  };
  const show = () => {
    if (closed || win.isDestroyed() || win.isVisible()) return;
    win.center();
    win.show();
  };
  const settle = (choice: "retry" | "quit") => {
    const resolve = answer;
    answer = null;
    resolve?.(choice);
  };

  win.webContents.on("did-finish-load", () => {
    loaded = true;
    render();
  });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (event, url) => {
    event.preventDefault();
    const command = parseStartWindowCommand(url);
    if (command === "open-log") opts.openLog();
    else if (command === "retry") settle("retry");
    else if (command === "quit") {
      if (answer !== null) settle("quit");
      else opts.quit();
    }
  });
  win.on("close", (event) => {
    if (closed) return;
    // Closing is quitting: an attempt that failed answers so; a start in progress asks the app.
    event.preventDefault();
    if (answer !== null) settle("quit");
    else opts.quit();
  });

  void win.loadURL(
    htmlUrl(startWindowHtml({ locale: opts.locale, iconDataUrl: iconDataUrl(opts.pageIconPath) })),
  );
  const timer = setTimeout(show, opts.showAfterMs);

  return {
    step(step) {
      if (view.view !== "starting") return;
      view = startingView({
        locale: opts.locale,
        appName: opts.appName,
        step,
        startedAt: view.startedAt,
      });
      render();
    },
    fail(failure) {
      view = failedView({
        locale: opts.locale,
        appName: opts.appName,
        kind: failure.kind,
        detail: failure.detail,
        logFile: opts.logFile,
      });
      if (!win.isDestroyed()) {
        win.setResizable(true);
        const bare = view.output.length === 0;
        const min = bare ? FAILED_BARE_SIZE : FAILED_MIN;
        const size = bare ? FAILED_BARE_SIZE : FAILED_SIZE;
        win.setMinimumSize(min.width, min.height);
        win.setSize(size.width, size.height);
        win.center();
      }
      render();
      clearTimeout(timer);
      show();
      if (!win.isDestroyed()) win.focus();
      return new Promise<"retry" | "quit">((resolve) => {
        answer = (choice) => {
          if (choice === "retry" && !win.isDestroyed()) {
            view = startingView({
              locale: opts.locale,
              appName: opts.appName,
              step: null,
              startedAt: Date.now(),
            });
            win.setMinimumSize(0, 0);
            win.setSize(STARTING_SIZE.width, STARTING_SIZE.height);
            win.setResizable(false);
            win.center();
            render();
          }
          resolve(choice);
        };
      });
    },
    close() {
      clearTimeout(timer);
      closed = true;
      settle("quit");
      if (!win.isDestroyed()) win.destroy();
    },
  };
}
