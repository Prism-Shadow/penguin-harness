/**
 * Desktop shell main process.
 *
 * HMR LAYER — MECHANISM ONLY (see packages/hmr/README.md). The
 * shell boots and hosts; it does not implement product behavior. It is also
 * the least updatable code in the system — a change here reaches users only
 * through a new installer — so a capability that could instead be delivered
 * by a platform push must be. A rejected example: widening the preload bridge
 * so the web UI could open DevTools, when the shell's own View menu already
 * does it. The page can still ask for DevTools — through the host-command
 * relay every other shell action uses (`open-devtools`), which needs no
 * bridge and no capability in the renderer.
 *
 * An ordinary client of the server on its data root (PENGUIN_HOME or ~/.penguin/data), plus a
 * special credential. On launch it connects to the server holding the root when there is one —
 * started by an earlier run of the app, by `penguin server|web`, by launchd or cron — and starts
 * one otherwise (server-choice.ts; a server it starts is forked as a utilityProcess, on last
 * launch's port when still free, so origin-scoped localStorage preferences survive restarts).
 * Either way the window is signed in with a session the shell mints straight into the data root
 * (desktop-session.ts), and the shell opens the desktop link to the server (server-link.ts), over
 * which it pushes its state and receives what the page asks of it. Nothing on the server or the
 * page behaves differently because of who started the server; the same mint answers any later
 * arrival at the sign-in page, which has no password anyone could type. Signing out is the
 * exception: it is a decision rather than a failure, so it is left to stand until the next
 * sign-in or the next launch.
 *
 * The window is a plain browser environment (no node integration); every capability flows
 * through the server's HTTP API. Its one preload is the window bridge (preload.ts), which carries
 * the window's own controls, its material, the shell's downloads and, for the macOS menu bar, which
 * of its commands the page answers and with which keys (menu-bridge.ts), and nothing else.
 *
 * Updating replaces the app's files, which no process of this installation may hold: before
 * the updater takes over, the shell closes its windows and stops every process running from the
 * installation — its own server, and any `penguin server|web` of this installation started
 * outside it (install-gate.ts, update-drain.ts; #2126).
 *
 * Tray: a system-tray icon is shown for as long as the app runs, and by default closing the
 * window only hides it, so the server and its background tasks keep running (see tray.ts;
 * both preferences live in userData/tray.json and Quit still goes through the graceful
 * stop). Settings › Appearance turns the icon off and on, reaching the shell over the desktop
 * link the client updater uses.
 *
 * Built-in browser: the main window (and no other) may host <webview> guests in the
 * `persist:penguin-browser` partition, and builtin-browser.ts relays raw CDP and cookie writes
 * for them over that same link. That relay is the only part of the browser the shell carries,
 * and it lives here because it has to: a guest's `webContents.debugger` and the partition's
 * session are main-process APIs that neither the page nor the server process can reach. The
 * tab registry, the page scripts, scan / exec / click, import and history are the server
 * platform's, delivered by push like any other product behavior.
 *
 * Folder access (macOS): on the Workspace picker's request, relayed over the same link, the
 * main process reads a protected folder once and opens System Settings at a privacy pane (see
 * folder-access.ts). It lives here because it has to: macOS asks about Desktop, Documents and
 * Downloads only on behalf of the app it holds responsible, and the app is this process. What
 * to tell the user about the outcome is the Web App's.
 *
 * Dev isolation: the dev profile — an unpackaged run, or any build launched with `--dev`
 * — takes a dev-suffixed identity (own userData, and with it the single-instance lock and
 * sticky port) and defaults to the ~/.penguin/dev-data root, so it runs beside an
 * installed release build (see app-identity.ts). Updating and the per-launch CLI link
 * repair stay with the release profile: both touch the one installation the two
 * instances share.
 *
 * Start window: a server this shell starts at launch is waited for as long as it is alive and
 * making progress (start-watch.ts), with a small window showing the step it reports; a start
 * that fails is explained in that window, with Retry, rather than in an error box (#2194; see
 * start-window.ts). It lives here because it has to: until the server answers there is no page
 * a push could deliver.
 *
 * Smoke hook (PENGUIN_DESKTOP_SMOKE=1): after the first load settles, print a
 * `DESKTOP-SMOKE-RESULT {json}` line (+ screenshot when PENGUIN_DESKTOP_SMOKE_SHOT is
 * set) and quit through the regular quit path, exercising the graceful server stop.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  app,
  autoUpdater as electronUpdater,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeTheme,
  Notification,
  powerMonitor,
  screen,
  session,
  shell,
  webContents,
} from "electron";
import type {
  IpcMainEvent,
  IpcMainInvokeEvent,
  MenuItemConstructorOptions,
  WebContents,
  WindowOpenHandlerResponse,
} from "electron";
import { installedWindowsDataLocation, resolveRoot } from "@prismshadow/penguin-core";
import { mintApiToken } from "@prismshadow/penguin-server/auth-token";
import { liveServerLock } from "@prismshadow/penguin-server/lock";
import { appIdentity, desktopDataRoot, resolveProfile } from "./app-identity.js";
import {
  createSignInGuard,
  isLoginPageUrl,
  mintShellCredential,
  planSignIn,
  signInFailureDialog,
} from "./desktop-session.js";
import type { OtherServer, SignInFailure } from "./desktop-session.js";
import { prepareInstall } from "./install-gate.js";
import { installScopeOf, listProcesses } from "./process-table.js";
import { processAlive, signalProcess, taskkill } from "./process-signals.js";
import { chooseServer, stopLockHolder, waitForServerLock } from "./server-choice.js";
import type { LockHolder } from "./server-choice.js";
import { openServerLink } from "./server-link.js";
import type { LinkWebSocket, ServerLink } from "./server-link.js";
import { drainFailureText, drainInstall } from "./update-drain.js";
import { embeddedCliEntry } from "./launcher.js";
import { endAtQuit, mayEndHard, watchUnwritten } from "./last-step.js";
import { webDistEntry, webDistFor } from "./web-dist.js";
import { resolveTrayIcon, resolveWindowIcon, WINDOW_ICON_RELPATH } from "./app-icon.js";
import { appWindowOptions, openAppWindow, parseOpenWindowRequest } from "./app-window.js";
import { createBuiltinBrowserShell } from "./builtin-browser.js";
import {
  cliCommandNotice,
  currentCliInstallKind,
  ensureCliCommand,
  installCliCommand,
  onCliCommandRecorded,
} from "./cli-install.js";
import {
  desktopLogFile,
  logLine,
  logServerOutput,
  startDesktopLog,
  stopDesktopLog,
} from "./desktop-log.js";
import { editMenuItems, runEditAction, runSpellingAction, spellingItems } from "./edit-menu.js";
import { handleFolderAccessFrame } from "./folder-access.js";
import type { FolderAccessFrameDeps } from "./folder-access.js";
import { applyLoginShellEnv } from "./login-shell-env.js";
import { MENU_COMMANDS } from "./menu-channel.js";
import type { MenuCommand } from "./menu-channel.js";
import { installMenuCommands } from "./menu-commands.js";
import type { MenuCommands } from "./menu-commands.js";
import { installAppMenu } from "./menu.js";
import type { AppMenuHandle } from "./menu.js";
import { NOTICE_CHANNEL } from "./notice-bridge.js";
import { installNotices, notificationSettingsUrl } from "./notices.js";
import { QUIT_LEAVE, leaveQuestion, quitGate, quitQuestion } from "./quit-question.js";
import type { Leaving } from "./quit-question.js";
import { isDevToolsKey, isMenuBarKey } from "./shortcuts.js";
import {
  requestServerShutdown,
  startEmbeddedServer,
  stopEmbeddedServer,
} from "./server-process.js";
import type { EmbeddedServer } from "./server-process.js";
import { serverWork } from "./server-work.js";
import { ServerStartFailure } from "./start-failure.js";
import { htmlUrl, windowFailedHtml } from "./start-window-page.js";
import { openStartWindow } from "./start-window.js";
import type { StartWindow } from "./start-window.js";
import { titleBarWindowOptions } from "./title-bar.js";
import {
  installWindowMaterial,
  materialWindowOptions,
  type WindowMaterialPage,
} from "./window-material.js";
import {
  readWindowAppearance,
  readWindowRow,
  writeWindowAppearance,
  writeWindowRow,
} from "./window-appearance.js";
import { resolveTrayLocale, TRAY_NAV_PATHS } from "./tray-menu.js";
import { afterUnloadAnswer, unloadPrompt } from "./unload-prompt.js";
import { storeWhenWindowsClose } from "./closing-window.js";
import { installWindowControls, reportMaximized } from "./window-controls.js";
import {
  besideWindow,
  followWindowPlace,
  readWindowPlace,
  windowOpening,
  writeWindowPlace,
} from "./window-place.js";
import type { WindowPlace } from "./window-place.js";
import { installShellDownloads } from "./shell-downloads.js";
import type { TrayLocale } from "./tray-menu.js";
import { installTray } from "./tray.js";
import type { TrayHandle } from "./tray.js";
import {
  parseTrayCommand,
  readTrayPrefs,
  trayStatusMessage,
  updateTrayPrefs,
} from "./tray-prefs.js";
import {
  checkForUpdatesManually,
  getUpdaterStatus,
  handleUpdaterCommand,
  initUpdater,
  noteMainWindowShown,
  onUpdaterStatus,
  setInstallGate,
  updatesAvailableInThisForm,
} from "./updater.js";
import {
  hostCommandsMessage,
  parseHostCommand,
  parseUpdaterCommand,
  updaterStatusMessage,
} from "./updater-status.js";
import {
  APP_MIN_SIZE,
  APP_WINDOW_OPTIONS,
  appOriginFor,
  childGoneLine,
  classifyWindowOpen,
  closeIsQuit,
  hidesOnClose,
  isAppUrl,
  isExternalScheme,
  isLocalSurfaceUrl,
  MAX_SERVER_RESTARTS,
  onLeaving,
  putAway,
  RENDERER_HEALTHY_MS,
  rendererGoneLine,
  rendererReloadDelayMs,
  restartDelayMs,
  urlForLog,
} from "./util.js";
import { registerWindowsAumid } from "./win-aumid.js";

// Identity first: the name decides the userData directory, which also keys the
// single-instance lock requested below — the dev profile takes a dev-suffixed identity
// so it runs beside an installed release build instead of quitting into its window
// (#292; see app-identity.ts).
const profile = resolveProfile({ argv: process.argv, isPackaged: app.isPackaged });
const identity = appIdentity(profile);
app.setName(identity.name);
// Windows toasts (the web app's notifications) are attributed to this AppUserModelID:
// electron-builder stamps it (the appId) on the installed shortcuts, and win-aumid.ts
// registers it under HKCU at startup. Keep the release value in sync with
// electron-builder.yml. Dev runs stamp the dev-suffixed id so their taskbar/toast
// identity never claims the installed app's.
if (process.platform === "win32") app.setAppUserModelId(identity.appUserModelId);

let win: BrowserWindow | null = null;
/**
 * The windows that show the App itself: the main one, and each one New Window opened. They carry
 * the window bridge (preload.ts), whose messages are heard from these alone; a preview, a
 * terminal or a page's own window is never among them.
 */
const appWindows = new Set<BrowserWindow>();
/** Where the window bridge is; the page of an app window gets it and no other page does. */
const preloadPath = (): string => path.join(app.getAppPath(), "dist", "preload.cjs");
/** Told when the main window's page changes, for the appearance it may not report. */
let materialPage: WindowMaterialPage | null = null;
/** Where a page last had the centre of its top row: the next window's lights start there. */
let rowCenter: number | undefined;
/** The macOS menu bar, and what the App's pages say about its entries (menu.ts, menu-commands.ts). */
let appMenuBar: AppMenuHandle | null = null;
let menuCommands: MenuCommands | null = null;
/**
 * The start window (start-window.ts), while a start of the shell's own server is in progress or
 * has failed and waits for Retry; it goes once the main window is on screen.
 */
let startWindow: StartWindow | null = null;
let tray: TrayHandle | null = null;
/** The Appearance switch's value; the tray exists exactly while this is true and one could be created. */
let showTrayIcon = true;
/**
 * The language the tray menu is drawn in. Seeded from the stored report, or from the device
 * when there is none, so the first menu of a fresh launch is already right — the Web App's
 * own report arrives only once a window has loaded far enough to send it.
 */
let trayLocale: TrayLocale = "en";
/** The server this shell started, while it runs; null when the server is someone else's (or none). */
let server: EmbeddedServer | null = null;
/** The desktop link to the server the window points at; null while there is none. */
let link: ServerLink | null = null;
/**
 * The built-in browser's guests and their relay (see the header). Frames for the server go over
 * the link; with none, a push is dropped and the server asks for the tabs once a link is up.
 */
const builtinBrowser = createBuiltinBrowserShell({
  post: (message) => link?.send(message),
  locale: () => trayLocale,
  log: (line) => logLine(`[shell] ${line}`),
});
/** The Workspace picker's macOS folder access (see the header); replies go over the link. */
const folderAccess: FolderAccessFrameDeps = {
  platform: process.platform,
  isPackaged: app.isPackaged,
  readdir: (dir) => fs.promises.readdir(dir),
  openExternal: (url) => shell.openExternal(url),
  post: (reply) => link?.send(reply),
  log: (line) => logLine(`[shell] ${line}`),
};
/** The origin of the server the window points at; null until boot resolves. */
let appOrigin: string | null = null;
let quitting = false;
/** An update is stopping everything before the swap (install-gate.ts); the windows close for it. */
let draining = false;
let stopPromise: Promise<void> | null = null;
/** Finishes what the app's pages leave to be written, before a quit's hard end. */
const allOnDisk = watchUnwritten(app, () => webContents.getAllWebContents());
let restartAttempts = 0;
/** The main window's page died this many times in a row; a page that stays up resets it. */
let rendererDeaths = 0;
let rendererHealthyTimer: NodeJS.Timeout | null = null;

// app.name, not a literal: a dev run raises this box while the installed build may be
// running beside it, and a dialog titled "PenguinHarness" cannot be attributed to either.
function fatal(context: string, err: unknown): void {
  const detail = err instanceof Error ? (err.stack ?? err.message) : String(err);
  dialog.showErrorBox(app.name, `${context}\n\n${detail}`);
  app.exit(1);
}

/**
 * Windows and Linux: the menu bar is hidden outright, not auto-hidden. With `autoHideMenuBar`
 * a lone Alt press pulled the bar up and took the keyboard from the page, so every Alt
 * combination the page or the terminal wanted (Alt+B, Alt+., Alt+Enter) was eaten. Hidden,
 * the application menu still exists — macOS keeps its system menu bar — and F10 brings the
 * bar up for the rare time it is wanted. The menu's own actions are offered from the page's
 * command palette (see http/routes/command.ts).
 *
 * The menu's ACCELERATORS are not something to rely on here. Chromium offers a key to the
 * page before it fires one, so anything the page consumes never reaches the menu — the
 * terminal alone claims Ctrl+Shift+C, Ctrl+Shift+V and Shift+Insert — and with the bar
 * hidden there is nothing on screen to reveal the binding either. A shortcut this shell
 * means to guarantee is bound here instead, on `before-input-event`, which runs BEFORE the
 * page sees the key.
 */
function hideMenuBar(target: BrowserWindow): void {
  if (process.platform === "darwin") return;
  target.setMenuBarVisibility(false);
  target.webContents.on("before-input-event", (event, input) => {
    if (isMenuBarKey(input)) {
      target.setMenuBarVisibility(!target.isMenuBarVisible());
      event.preventDefault();
    } else if (isDevToolsKey(input)) {
      toggleDevTools();
      event.preventDefault();
    }
  });
}

/**
 * Electron draws no right-click menu, and a browser's is what the Web App leaves its fields
 * and its unclaimed selections to; so the shell offers the edit group there (edit-menu.ts),
 * in the Web App's language. A page that draws its own menu (the conversation, the Files
 * panel, the terminal) calls `preventDefault` on `contextmenu`, and then Electron raises no
 * `context-menu` at all, so the two never stack. The `<webview>` guests are other contents
 * with a menu of their own (builtin-browser.ts).
 */
function offerEditMenu(target: BrowserWindow): void {
  const contents = target.webContents;
  contents.on("context-menu", (_event, params) => {
    const entry = (label: string, run: () => void): MenuItemConstructorOptions => ({
      label,
      click: () => {
        if (!contents.isDestroyed()) run();
      },
    });
    const spelling = spellingItems({
      locale: trayLocale,
      misspelledWord: params.misspelledWord,
      dictionarySuggestions: params.dictionarySuggestions,
    }).map((item) => entry(item.label, () => runSpellingAction(contents, item)));
    const edit = editMenuItems({
      locale: trayLocale,
      isEditable: params.isEditable,
      selectionText: params.selectionText,
      editFlags: params.editFlags,
    }).map((item) => entry(item.label, () => runEditAction(contents, item.action)));
    if (spelling.length + edit.length === 0) return;
    const between: MenuItemConstructorOptions[] =
      spelling.length > 0 && edit.length > 0 ? [{ type: "separator" }] : [];
    Menu.buildFromTemplate([...spelling, ...between, ...edit]).popup({ window: target });
  });
}

/**
 * DevTools as its own window (`detach`) rather than a pane: a console error is usually being
 * copied out to someone else, and a docked panel reflows the page under it while that happens.
 *
 * `openDevTools` is what the palette's command runs — it says "open", so an open window is
 * focused rather than closed. A key that people press twice toggles.
 */
function openDevTools(): void {
  if (win === null) return;
  const contents = win.webContents;
  if (contents.isDevToolsOpened()) contents.devToolsWebContents?.focus();
  else contents.openDevTools({ mode: "detach" });
}

function toggleDevTools(): void {
  if (win === null) return;
  if (win.webContents.isDevToolsOpened()) win.webContents.closeDevTools();
  else win.webContents.openDevTools({ mode: "detach" });
}

/** Keeps the main window's place in the data root, for the next time it opens. */
function rememberPlace(place: WindowPlace): void {
  if (shellDataRoot === null) return;
  try {
    writeWindowPlace(shellDataRoot, place);
  } catch (err) {
    logLine(`[shell] the window's place could not be saved: ${String(err)}`);
  }
}

function createWindow(url: string): void {
  // Linux window/taskbar icon (and Windows dev runs); packaged Windows uses the exe
  // resources and macOS its bundle icns, so those ignore it (see app-icon.ts).
  const iconPath = resolveWindowIcon(app.getAppPath(), process.platform);
  // Where it was when it last closed (window-place.ts).
  const opening = windowOpening(
    shellDataRoot === null ? null : readWindowPlace(shellDataRoot),
    screen.getAllDisplays(),
    screen.getPrimaryDisplay(),
  );
  win = new BrowserWindow({
    ...opening.bounds,
    minWidth: APP_MIN_SIZE.width,
    minHeight: APP_MIN_SIZE.height,
    show: false,
    autoHideMenuBar: true,
    // No system title bar: the Web App's top row takes its place (see title-bar.ts).
    ...titleBarWindowOptions(process.platform, rowCenter),
    // macOS: filled as the page is, until the material comes behind it (window-material.ts).
    ...materialWindowOptions(process.platform, nativeTheme.shouldUseDarkColors),
    ...(iconPath !== null ? { icon: iconPath } : {}),
    webPreferences: {
      // The window is a plain browser: no Node — the minimal attack surface. The preload is
      // the window bridge alone, isolated and sandboxed like the page (preload.ts).
      preload: preloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // The built-in browser's tabs are <webview> guests of this page. This window only:
      // windows it opens are built from their own preferences, which leave the tag off.
      webviewTag: true,
    },
  });
  builtinBrowser.host(win);
  followWindowPlace(win, {
    displayOf: (bounds) => screen.getDisplayMatching(bounds),
    write: rememberPlace,
  });
  adoptAppWindow(win);
  win.once("ready-to-show", () => {
    if (opening.maximized) win?.maximize();
    win?.show();
    if (opening.fullScreen) win?.setFullScreen(true);
    closeStartWindow();
  });
  // The automatic update schedule reaches the network: it starts once a window is on screen.
  win.once("show", noteMainWindowShown);
  // Close-to-tray: the window goes away, the app and its embedded server stay, and the tray
  // icon is the way back. Every real exit — the tray's Quit, the app menu's, an OS logout, an
  // update's restart — is announced before the window is asked to close, which is what
  // `quitting` reports (see onLeaving). Hiding unloads nothing,
  // so it asks nothing; a real close of a page with unsaved edits asks (below).
  win.on("close", (event) => {
    const hide = hidesOnClose({
      quitting,
      trayShown: tray !== null,
      closeToTray: tray?.closeToTray() ?? false,
    });
    if (hide) {
      event.preventDefault();
      if (win !== null) putAway(win, process.platform);
    } else if (quitInsteadOfClosing()) event.preventDefault();
  });
  win.on("closed", () => {
    win = null;
  });
  // Unsaved edits ask before the window goes (see armUnloadPrompt).
  armUnloadPrompt(win);
  // New windows, from this window and from every window it opens, go through one rule
  // (classifyWindowOpen): only the Workspace preview hand-off, a preview page and a detached
  // terminal get a window of this app, and a conversation one the shell opens; other sites go to the system browser; anything else
  // on this instance is refused, since every other app path boots a second copy of the App.
  // This window gets no exception of its own: the handler is not told which frame asked, and
  // the Files panel previews Agent-written HTML in an iframe that allows popups, so any window
  // allowed here is one that HTML can open too — a hidden one, it could own outright.
  const contents = win.webContents;
  contents.setWindowOpenHandler(({ url: target }) =>
    openWindowFor(target, contents.getURL(), iconPath),
  );
  hideMenuBar(win);
  offerEditMenu(win);
  win.webContents.on("did-create-window", (child) => guardOpenedWindow(child, iconPath));
  // The catch-all for every route to the sign-in page — a session that lapsed, a server that
  // came back on another data root. The page asks for a password this installation does not
  // have, so the shell answers it the way it signs every window in (see signInFromDataRoot). Both events are needed: the App routes to the
  // sign-in page within the loaded page, and the server redirects to it across a load.
  win.webContents.on("did-navigate", (_event, url) => {
    materialPage?.navigated();
    onMainWindowNavigated(url);
  });
  win.webContents.on("did-finish-load", () => materialPage?.loaded());
  win.webContents.on("did-navigate-in-page", (_event, url, isMainFrame) => {
    if (isMainFrame) onMainWindowNavigated(url);
  });
  watchForSignOut(win);
  // The page's renderer died (the app-level handler below logs why): reload it, after a pause
  // that grows while it keeps dying, so a page that crashes as it loads cannot spin.
  const target = win;
  target.webContents.on("render-process-gone", () => reloadAfterRendererDeath(target));
  target.webContents.on("unresponsive", () => logLine("[shell] the window stopped responding"));
  target.webContents.on("responsive", () => logLine("[shell] the window responds again"));
  armSmokeProbe(win);
  void win.loadURL(url);
}

/** Makes the close of the last window the quit it is (closeIsQuit); true when it did. */
function quitInsteadOfClosing(): boolean {
  const quits = closeIsQuit({
    platform: process.platform,
    leaving: quitting || draining,
    otherWindows: BrowserWindow.getAllWindows().length - 1,
  });
  // Once this close has been held: the quit closes the window again.
  if (quits) setImmediate(() => app.quit());
  return quits;
}

/** The question before a leaving; it knows when the system itself is on its way out. */
const leave = leaveQuestion();

/**
 * Asks before the server is stopped under work in progress (quit-question.ts); true at once when
 * nothing would be cut off.
 */
function agreesToLeave(origin: string, leaving: Leaving): Promise<boolean> {
  return leave.agrees({
    work: () => serverWork(origin, shellCredential()),
    ask: async (work, gone) => {
      logLine(`[shell] asking before the ${leaving}: ${JSON.stringify(work)}`);
      const question = { ...quitQuestion(trayLocale, app.name, work, leaving), signal: gone };
      // On the window when one is up, which comes forward with it: a quit from the tray or the Dock
      // finds the app behind others, where nobody would see the question.
      const host = win !== null && win.isVisible() ? win : null;
      if (host !== null) host.show();
      else app.focus({ steal: true });
      const { response } = await (host !== null
        ? dialog.showMessageBox(host, question)
        : dialog.showMessageBox(question));
      return response === QUIT_LEAVE;
    },
  });
}

/**
 * Takes a window that shows the App itself among the app's own: its page may drive the window
 * bridge until it closes, and for that it never leaves the App's origin. A preview page is
 * Agent-written HTML served from another one, and a link or a redirect to it would hand it the
 * bridge.
 */
function adoptAppWindow(host: BrowserWindow): void {
  const contents = host.webContents;
  appWindows.add(host);
  host.once("closed", () => {
    appWindows.delete(host);
    appMenuBar?.refresh();
  });
  // A page that comes after this one has not said yet which of the menu's commands it answers.
  contents.on("did-navigate", () => menuCommands?.navigated(contents));
  // A window can be on screen some frames before its page is: only then can a pixel of the page be
  // copied, and only then may the desktop come behind it. A copy that fails must not keep it out.
  const whenPainted = () => {
    if (host.isDestroyed() || !host.isVisible()) return;
    const painted = () => materialPage?.painted(host);
    contents.capturePage({ x: 0, y: 0, width: 1, height: 1 }).then(painted, painted);
  };
  host.on("show", whenPainted);
  host.on("restore", whenPainted);
  // A load that fails ends on the browser's own error page, which paints no ground, and no
  // navigation is reported for it.
  contents.on("did-fail-load", (_event, code, _reason, _url, isMainFrame) => {
    if (isMainFrame && code !== LOAD_ABORTED) materialPage?.failed(host);
  });
  // A page loaded into a window on screen has nothing on it yet, not even once it asks.
  contents.on("did-navigate", () => materialPage?.replaced(host));
  contents.on("dom-ready", () => {
    if (!host.isVisible()) return;
    contents.executeJavaScript(PAGE_PAINTED).then(whenPainted, () => undefined);
  });
  reportMaximized(host);
  const stayOnApp = (event: {
    readonly url: string;
    readonly isMainFrame: boolean;
    readonly defaultPrevented: boolean;
    preventDefault(): void;
  }): void => {
    // Already refused by a window's own guard, which has handed the link on (guardOpenedWindow).
    if (!event.isMainFrame || event.defaultPrevented || isAppUrl(event.url, appOrigin)) return;
    event.preventDefault();
    openInSystem(event.url);
  };
  contents.on("will-navigate", stayOnApp);
  contents.on("will-redirect", stayOnApp);
}

/** Run in a page: resolves once something of it has been on screen. */
const PAGE_PAINTED = `new Promise((painted) => {
  new PerformanceObserver((list, observer) => {
    if (list.getEntriesByName("first-contentful-paint").length === 0) return;
    observer.disconnect();
    painted();
  }).observe({ type: "paint", buffered: true });
})`;

/** Chromium's ERR_ABORTED: a load that another one replaced, or that was called off. */
const LOAD_ABORTED = -3;

/** Shows a window New Window opened, once: what comes later must not take the focus back. */
function showNewWindow(child: BrowserWindow): void {
  if (!child.isDestroyed() && !child.isVisible()) child.show();
}

/**
 * Reloads the main window's page after its renderer died: at once the first time, then after
 * a growing pause (rendererReloadDelayMs) while it keeps dying. A page that then stays up for
 * RENDERER_HEALTHY_MS starts the ladder over.
 */
function reloadAfterRendererDeath(target: BrowserWindow): void {
  if (rendererHealthyTimer !== null) clearTimeout(rendererHealthyTimer);
  rendererHealthyTimer = null;
  const wait = rendererReloadDelayMs(rendererDeaths);
  rendererDeaths += 1;
  if (wait > 0) logLine(`[shell] the window's page keeps dying; reloading it in ${wait} ms`);
  setTimeout(() => {
    if (quitting || target.isDestroyed()) return;
    target.webContents.reload();
    rendererHealthyTimer = setTimeout(() => {
      rendererDeaths = 0;
      rendererHealthyTimer = null;
    }, RENDERER_HEALTHY_MS);
  }, wait);
}

/**
 * Answers a window-open request from any window of this app (see classifyWindowOpen in
 * util.ts). A refusal is logged, by origin and path only: the user clicked something, and
 * this line is the one trace of why nothing opened.
 */
function openWindowFor(
  target: string,
  opener: string,
  iconPath: string | null,
): WindowOpenHandlerResponse {
  switch (classifyWindowOpen(target, appOrigin, opener)) {
    case "window":
      return {
        action: "allow",
        // Electron merges the page's `window.open` feature string under this override, so
        // every key a page could use to hide the window is pinned here (APP_WINDOW_OPTIONS).
        overrideBrowserWindowOptions: {
          ...(iconPath !== null ? { icon: iconPath } : {}),
          // Same hardening as the main window: a preview is Agent-written, untrusted HTML
          // and must never get Node. Nor <webview>, the main window's alone: Electron copies
          // an opener's preference only when it is the safe one, so without this line the
          // main window's `webviewTag: true` leaves a features string (`webviewTag=yes`) in
          // charge. An opener's preload is never copied, so the window bridge stays with the
          // app's own windows: these keep the system's title bar.
          webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
            webviewTag: false,
          },
          ...APP_WINDOW_OPTIONS,
        },
      };
    case "app":
      openAppPage(target);
      return { action: "deny" };
    case "external":
      void shell.openExternal(target);
      return { action: "deny" };
    case "deny":
      logLine(`[shell] refused to open a window for ${urlForLog(target)}`);
      return { action: "deny" };
  }
}

/**
 * The rules a window opened by this app lives under — and, in turn, every window that one
 * opens: a window-open handler belongs to one window, so a window opened from a preview page
 * would otherwise open anything at all. Its navigation policy is "stay within this instance's
 * loopback surface": a child lands on the preview host after the redirect, and the main
 * window's stricter app-origin-only rule would bounce the preview itself out. A window stays
 * open when one of its links opens externally.
 *
 * The window is also kept where the user can see it. APP_WINDOW_OPTIONS pins what the page's
 * feature string could hide, but a position is not an option to pin — `left`/`top` arrive as
 * `x`/`y` — so the window is centered here instead, and the page's own `moveTo`/`resizeTo`,
 * which Electron would otherwise apply, is refused: off-screen is hidden too.
 */
function guardOpenedWindow(child: BrowserWindow, iconPath: string | null): void {
  hideMenuBar(child);
  offerEditMenu(child);
  child.center();
  child.on("close", (event) => {
    if (quitInsteadOfClosing()) event.preventDefault();
  });
  child.webContents.on("content-bounds-updated", (event) => event.preventDefault());
  const contents = child.webContents;
  contents.setWindowOpenHandler(({ url: target }) =>
    openWindowFor(target, contents.getURL(), iconPath),
  );
  child.webContents.on("did-create-window", (next) => guardOpenedWindow(next, iconPath));
  // A session that dies while a child window is open sends that window to the sign-in page
  // too — the App's guard redirects on the first 401, wherever it is rendered. A sign-in form
  // is of no use in a subordinate surface: there is no password to type, and signing back in
  // is the main window's business, which it now does by itself. So the child closes instead,
  // which for a detached terminal returns its tab to the dock in the main window rather than
  // stranding it behind a form. A preview window never reaches this page: an unauthorized
  // preview hand-off answers with an API error, not the App.
  const closeOnSignInPage = (url: string): void => {
    if (isLoginPageUrl(url, appOrigin)) child.close();
  };
  child.webContents.on("did-navigate", (_event, url) => closeOnSignInPage(url));
  child.webContents.on("did-navigate-in-page", (_event, url, isMainFrame) => {
    if (isMainFrame) closeOnSignInPage(url);
  });
  child.webContents.on("will-navigate", (event, target) => {
    if (!isLocalSurfaceUrl(target, appOrigin)) {
      event.preventDefault();
      openInSystem(target);
    }
  });
}

/**
 * Unsaved edits ask before the window goes: the Web App holds a `beforeunload` listener for
 * exactly as long as a form is dirty, and Electron draws nothing for that — without an answer
 * here it cancels the close silently. The shell asks in the page's place, over the window
 * (shown first, since a Quit from the tray may find it hidden), and lets the page go only on
 * "discard" (see unload-prompt.ts). The main window and every window of the full App — New
 * Window opens one — arm this; a preview or terminal window hosts no editor, so nothing there
 * ever asks.
 */
function armUnloadPrompt(host: BrowserWindow): void {
  host.webContents.on("will-prevent-unload", (event) => {
    if (host.isDestroyed()) return;
    host.show();
    const answer = afterUnloadAnswer(
      dialog.showMessageBoxSync(host, unloadPrompt(trayLocale, app.name)),
      quitting,
    );
    quitting = answer.quitting;
    if (answer.unload) event.preventDefault();
  });
}

/** A navigation that leaves the app: a web or mail link goes to the system; any other scheme is refused. */
function openInSystem(target: string): void {
  if (isExternalScheme(target)) void shell.openExternal(target);
  else logLine(`[shell] refused to hand ${urlForLog(target)} to the system`);
}

/**
 * Bring the main window forward, whatever state it is in: hidden by close-to-tray, minimized,
 * or gone entirely (a closed window with close-to-tray off). Used by the tray icon, a second
 * launch, and the macOS Dock.
 */
function showMainWindow(): void {
  if (win === null) {
    if (appOrigin !== null) createWindow(`${appOrigin}/`);
    return;
  }
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

/**
 * Tray navigation. The window is a plain browser, so a destination is just a URL to load —
 * no IPC channel into the Web App. Before boot resolves an origin there is nowhere to go, and
 * showing the window is the whole action. A window that has to be created starts on the
 * destination rather than on the app root: loading `/` first would boot the whole Web App
 * only to abort it a tick later, with the aborted load's rejection going unhandled.
 */
function navigateMainWindow(target: string): void {
  if (appOrigin === null) {
    showMainWindow();
    return;
  }
  const url = `${appOrigin}${target}`;
  if (win === null) {
    createWindow(url);
    return;
  }
  showMainWindow();
  void win.loadURL(url);
}

/** The page behind a message, when it is the App's own page in a window of the App. */
function ownAppPage(event: IpcMainEvent | IpcMainInvokeEvent, what: string): WebContents | null {
  const owner = BrowserWindow.fromWebContents(event.sender);
  if (
    owner !== null &&
    appWindows.has(owner) &&
    event.senderFrame === event.sender.mainFrame &&
    isAppUrl(event.sender.getURL(), appOrigin)
  )
    return event.sender;
  logLine(`[shell] refused a ${what} from a page other than the App's`);
  return null;
}

// --- notifications -------------------------------------------------------

function newNotification(text: { title: string; body: string }): Notification {
  // macOS shows the app's own icon, and would add this one as a picture.
  const icon =
    process.platform === "darwin" ? null : resolveWindowIcon(app.getAppPath(), process.platform);
  return new Notification({ ...text, ...(icon !== null ? { icon } : {}) });
}

/** Shows a system notification; returns what takes it away. */
function raiseNotification(text: { title: string; body: string }, clicked: () => void): () => void {
  const notification = newNotification(text);
  notification.on("click", () => {
    notification.close();
    clicked();
  });
  notification.show();
  return () => notification.close();
}

/**
 * How long a trial waits for the system's word. macOS may first ask the person, who takes a while;
 * a system that says nothing at all is taken to have shown it.
 */
const TRIAL_ANSWER_MS = 15_000;

/** Shows a notification as a trial; false when the system says it did not show it. */
function tryNotification(text: { title: string; body: string }): Promise<boolean> {
  if (!Notification.isSupported()) return Promise.resolve(false);
  return new Promise((resolve) => {
    const notification = newNotification(text);
    const timer = setTimeout(() => resolve(true), TRIAL_ANSWER_MS);
    const answer = (shown: boolean) => {
      clearTimeout(timer);
      resolve(shown);
    };
    notification.on("show", () => answer(true));
    notification.on("failed", (_event, error) => {
      logLine(`[shell] the system did not show a notification: ${error}`);
      answer(false);
    });
    notification.on("click", () => notification.close());
    notification.show();
  });
}

/** Brings the main window forward and has its page go to a conversation. */
function openConversationInMain(sessionId: string): void {
  // A page that is still loading would miss the message: it loads the conversation instead.
  if (win === null || win.webContents.isLoadingMainFrame()) {
    navigateMainWindow(`/chat/${sessionId}`);
    return;
  }
  showMainWindow();
  win.webContents.send(NOTICE_CHANNEL.open, sessionId);
}

/** The path of the App's page a window shows; empty while it shows none. */
function appPathOf(target: BrowserWindow): string {
  const url = target.webContents.getURL();
  return isAppUrl(url, appOrigin) ? new URL(url).pathname : "";
}

// --- the menu bar's commands ----------------------------------------------

/** The window of the App in front of the person, if one is. */
function frontAppWindow(): BrowserWindow | null {
  const front = BrowserWindow.getFocusedWindow();
  return front !== null && appWindows.has(front) ? front : null;
}

/** Whether an entry for one of the page's commands would do something now. */
function menuCommandEnabled(id: MenuCommand): boolean {
  if (appOrigin === null) return false;
  const opens = MENU_COMMANDS[id] === "app";
  // A window that has just closed is no longer among them, though `win` may still name it.
  const main = win !== null && appWindows.has(win) ? win : null;
  const target = frontAppWindow() ?? (opens ? main : null);
  // No window: such a command opens one. A page that has said nothing yet is still loading.
  if (target === null) return opens;
  return menuCommands?.answers(target.webContents, id) ?? opens;
}

/**
 * Runs one of the page's commands for the menu bar: in the window of the App in front, or, for a
 * command that opens something of its own, in the main window, which comes forward for it.
 */
function runMenuCommand(id: MenuCommand, byKey: boolean): void {
  if (menuCommands === null) return;
  const front = frontAppWindow();
  if (front !== null) {
    menuCommands.run(front.webContents, id, byKey);
    return;
  }
  if (MENU_COMMANDS[id] !== "app") return;
  // With no page to ask, a new chat is an address like any other, as it is for the tray. It also
  // is for a page that never answers: an older server's.
  if (id === "chat.new" && (win === null || menuCommands.answers(win.webContents, id) === null)) {
    navigateMainWindow(TRAY_NAV_PATHS["new-session"]);
    return;
  }
  showMainWindow();
  if (win !== null) menuCommands.run(win.webContents, id, byKey);
}

// --- signing the window in -------------------------------------------------

/** The data root this shell owns; null until boot resolves it. */
let shellDataRoot: string | null = null;
/** The server the window points at, as its lock records it, so a failure can name the process. */
let currentServer: OtherServer | null = null;
/**
 * Which arrivals at the sign-in page the shell answers with a session — one attempt per
 * stay, and none at all after a sign-out. It starts fresh with the process, which is what
 * makes a launch the way back in after signing out (see desktop-session.ts).
 */
const signInGuard = createSignInGuard();

/**
 * Puts a session cookie for the current origin into the window's cookie store, by minting a
 * session row in the data root this shell owns. False means it could not and the dialog
 * explaining that is up; the caller then lets the window reach the sign-in page, which is at
 * least a page with an explanation behind it rather than a dead end.
 */
async function signInFromDataRoot(): Promise<boolean> {
  const root = shellDataRoot;
  if (root === null || appOrigin === null) return false;
  const plan = planSignIn({ root, origin: appOrigin, mint: mintApiToken });
  if (plan.outcome === "failed") {
    showSignInFailure(root, plan.failure);
    return false;
  }
  try {
    await session.defaultSession.cookies.set(plan.cookie);
    return true;
  } catch (err) {
    // The row exists and the cookie store refused it. Rare enough to have no handling of its
    // own, and identical from where the user sits, so it takes the same explanation.
    showSignInFailure(root, { reason: "failed", detail: String(err) });
    return false;
  }
}

/** Reports a failed sign-in: one line in the log, and the dialog the user acts on. */
function showSignInFailure(dataRoot: string, failure: SignInFailure): void {
  logLine(`[shell] the window could not be signed in: ${failure.detail}`);
  const opts = {
    type: "warning" as const,
    title: app.name,
    ...signInFailureDialog({ dataRoot, server: currentServer, failure }),
  };
  void (win !== null ? dialog.showMessageBox(win, opts) : dialog.showMessageBox(opts));
}

/** The App's sign-out, as a request pattern: the one intent a navigation cannot express. */
const SIGN_OUT_REQUEST = "*://*/api/auth/logout";

/**
 * Watches for the App ending the session on purpose, which the catch-all must not undo.
 * A sign-out leads to the same page as an expired session and needs the opposite answer, and
 * the page never tells the shell which it is — so the intent is read off the request the App
 * makes to end the session. The listener belongs to the session rather than to one window, so
 * a sign-out from any window of this app counts, and registering it again replaces it.
 */
function watchForSignOut(target: BrowserWindow): void {
  target.webContents.session.webRequest.onCompleted({ urls: [SIGN_OUT_REQUEST] }, (details) => {
    // A refused sign-out leaves the session alive, so the window never reaches the sign-in
    // page, and there is nothing to suppress.
    if (details.statusCode < 400 && isAppUrl(details.url, appOrigin)) signInGuard.signedOut();
  });
}

/** Runs the guard's decision for wherever the main window has just landed. */
function onMainWindowNavigated(url: string): void {
  if (signInGuard.arrived(url, appOrigin) !== "rescue") return;
  void signInFromDataRoot().then((signedIn) => {
    // The app root, not a reload: the page underneath IS the sign-in page, and reloading it
    // shows it for a beat before the App redirects a signed-in window away from it. A failed
    // attempt loads nothing — the window is already going where it would be sent.
    const landing = signedIn && appOrigin !== null ? `${appOrigin}/` : null;
    signInGuard.tried(landing);
    if (landing !== null) void win?.loadURL(landing);
  });
}

// --- tray -----------------------------------------------------------------

/**
 * Creates the tray icon if the preference asks for one and there is none. Idempotent: the
 * app installs exactly one tray, and a platform that cannot host one (a Linux desktop
 * without a tray, a headless run) simply leaves `tray` null — see installTray.
 */
function openTray(): void {
  // `quitting`: the app is on its way out (the icon goes at will-quit), and a frame still in
  // flight from the page must not put one back for the seconds the graceful server stop takes.
  if (quitting || !showTrayIcon || tray !== null) return;
  tray = installTray({
    userDataDir: app.getPath("userData"),
    iconPath: resolveTrayIcon(app.getAppPath(), process.platform),
    appName: app.name,
    locale: trayLocale,
    onShowWindow: showMainWindow,
    onNavigate: navigateMainWindow,
    onQuit: () => app.quit(),
    log: (line) => logLine(`[shell] ${line}`),
  });
}

/**
 * Applies Settings › Appearance's tray switch: the icon appears or goes at once, no
 * restart, and the choice is stored for the next launch. Turning it off also turns off
 * close-to-tray in effect — with no icon the window's close handler stops intercepting
 * (see hidesOnClose), so the window can never hide where nothing could bring it back.
 */
function setShowTrayIcon(next: boolean): void {
  showTrayIcon = next;
  try {
    updateTrayPrefs(app.getPath("userData"), { showTrayIcon: next });
  } catch (err) {
    logLine(`[shell] the tray preference could not be saved: ${String(err)}`);
  }
  if (next) {
    openTray();
  } else {
    tray?.dispose();
    tray = null;
  }
  pushTrayStatus();
}

/** Tells the page what the tray is actually doing, which is what its switch renders. */
function pushTrayStatus(): void {
  link?.send(trayStatusMessage(showTrayIcon, trayLocale));
}

/**
 * Applies the Web App's UI language to the tray menu. The menu is built per popup, so a
 * change costs nothing until the next one is opened — except on Linux, where the menu is
 * attached to the icon and has to be rebuilt in place; the tray handle does that itself.
 */
function setTrayLocale(next: TrayLocale): void {
  if (next === trayLocale) return;
  trayLocale = next;
  try {
    updateTrayPrefs(app.getPath("userData"), { locale: next });
  } catch (err) {
    logLine(`[shell] the tray language could not be saved: ${String(err)}`);
  }
  tray?.setLocale(next);
  appMenuBar?.refresh();
  pushTrayStatus();
}

/**
 * What this shell offers the page's command palette, announced whenever a link comes up and
 * again after every recorded `penguin` install attempt — the install's banner follows that
 * record (cli-install.ts cliCommandNotice).
 */
function hostCommandsFrame(): ReturnType<typeof hostCommandsMessage> {
  return hostCommandsMessage(
    [
      ...(currentCliInstallKind() !== null ? (["install-cli"] as const) : []),
      ...(updatesAvailableInThisForm() ? (["check-updates"] as const) : []),
      // Unconditional: every Electron build has DevTools, packaged ones included.
      "open-devtools",
    ],
    { "install-cli": cliCommandNotice() },
  );
}

/** The window New Window opened last, which the next one steps on from. */
let lastOpened: BrowserWindow | null = null;

/** Another window on the App (app-window.ts): on its front page, for New Window, or on the given one. */
function newAppWindow(page = "/"): void {
  const iconPath = resolveWindowIcon(app.getAppPath(), process.platform);
  const last = lastOpened?.isDestroyed() === false ? lastOpened : null;
  const from = frontAppWindow() ?? (win?.isVisible() ? win : last);
  openAppWindow(
    {
      origin: appOrigin,
      options: appWindowOptions({
        iconPath,
        preload: preloadPath(),
        platform: process.platform,
        dark: nativeTheme.shouldUseDarkColors,
        rowCenter,
      }),
      create: (options) => new BrowserWindow(options),
      guard: (child) => {
        guardOpenedWindow(child, iconPath);
        adoptAppWindow(child);
        // A window of the full App can hold unsaved edits like the main one can: answer the
        // page's refusal the same way instead of letting Electron cancel the close silently.
        armUnloadPrompt(child);
      },
      place: (child) => {
        lastOpened = child;
        if (from === null) return;
        const displayOf = (other: BrowserWindow) => screen.getDisplayMatching(other.getBounds());
        const { id, workArea } = displayOf(from);
        const there = last !== null && displayOf(last).id === id ? last.getNormalBounds() : null;
        // The main window put away in the tray leaves its place free.
        const open = [...appWindows]
          .filter((other) => other !== child && (other !== win || other.isVisible()))
          .map((other) => other.getNormalBounds());
        child.setBounds(besideWindow(from.getNormalBounds(), workArea, there, open));
      },
      whenFailed: (child, then) =>
        child.webContents.on("did-fail-load", (_event, code, reason, _url, isMainFrame) => {
          if (isMainFrame && code !== LOAD_ABORTED) then(reason);
        }),
      failedPage: htmlUrl(
        windowFailedHtml({ locale: trayLocale, retryUrl: `${appOrigin}${page}` }),
      ),
      whenPainted: (child, then) => child.once("ready-to-show", then),
      show: showNewWindow,
      load: (child, url) => child.loadURL(url),
      log: logLine,
    },
    page,
  );
}

/** A page of the App in a window of its own, or the one it has already; a new chat is always new. */
function openAppPage(target: string): void {
  const { origin, pathname, search } = new URL(target);
  const open = [...appWindows].find((other) => {
    const url = other.webContents.getURL();
    return (
      pathname !== "/chat/new" &&
      other !== win &&
      isAppUrl(url, origin) &&
      new URL(url).pathname === pathname
    );
  });
  if (open === undefined) {
    newAppWindow(`${pathname}${search}`);
    return;
  }
  bringToFront(open);
}

/** Shows a window New Window opened, in whatever state it is. */
function bringToFront(target: BrowserWindow): void {
  if (target.isMinimized()) target.restore();
  target.show();
}

/**
 * One frame from the server, relayed from the page: the account-menu row's check/install frames
 * go to the updater, the Appearance switch's to the tray, the built-in browser's commands to its
 * guests and the Workspace picker's folder-access requests to folder-access.ts.
 */
function handleShellFrame(message: unknown): void {
  if (builtinBrowser.handle(message)) return;
  if (handleFolderAccessFrame(message, folderAccess)) return;
  if (parseOpenWindowRequest(message)) {
    newAppWindow();
    return;
  }
  const action = parseUpdaterCommand(message);
  if (action !== null) {
    handleUpdaterCommand(action);
    return;
  }
  // The page's command palette asking for a host command — what the menu items ran.
  const host = parseHostCommand(message);
  if (host === "install-cli") {
    void installCliCommand(win);
    return;
  }
  if (host === "check-updates") {
    void checkForUpdatesManually();
    return;
  }
  if (host === "open-devtools") {
    openDevTools();
    return;
  }
  const command = parseTrayCommand(message);
  if (command !== null) {
    if (command.locale !== undefined) setTrayLocale(command.locale);
    if (command.showTrayIcon !== undefined) setShowTrayIcon(command.showTrayIcon);
  }
}

/**
 * Everything the server should know about this shell, pushed whenever a link comes up: a
 * server that just started, restarted, or was started by someone else must not start blind.
 */
function pushShellState(): void {
  link?.send(updaterStatusMessage(getUpdaterStatus()));
  pushTrayStatus();
  link?.send(hostCommandsFrame());
}

// --- the server ------------------------------------------------------------

/**
 * The shell's own credential for the link's handshake and the shutdown endpoint: a fresh,
 * short-lived `desktop` session minted into the data root each time (desktop-session.ts).
 */
function shellCredential(): string | null {
  const root = shellDataRoot;
  if (root === null) return null;
  const minted = mintShellCredential({ root, mint: mintApiToken });
  if (minted.outcome === "minted") return minted.cookie;
  logLine(`[shell] could not mint the shell's credential: ${minted.failure.detail}`);
  return null;
}

/** Consecutive failed links to the same server; an open link resets it. */
let linkFailures = 0;
const LINK_RETRY_MAX_MS = 30_000;

/** Opens the desktop link to `origin`, replacing any link the shell holds. */
function linkTo(origin: string): void {
  link?.close();
  link = openServerLink({
    origin,
    credential: shellCredential,
    // Node's WebSocket (the main process') takes the handshake's headers in its second argument.
    createSocket: (url, init) =>
      new WebSocket(url, init as unknown as string[]) as unknown as LinkWebSocket,
    onOpen: () => {
      linkFailures = 0;
      pushShellState();
    },
    onFrame: handleShellFrame,
    onClose: ({ replaced }) => void onLinkClosed(origin, replaced),
    log: logLine,
  });
}

/** A re-resolution in progress, so a burst of link closes and exits runs it once. */
let resolving: Promise<void> | null = null;

/**
 * The link went down without the shell closing it. Another shell taking it is final. Otherwise
 * the server may still be there (a blip, a refused handshake) — relink after a growing pause —
 * or gone, in which case the shell chooses a server again, giving one it did not start the
 * grace period to come back first (server-choice.ts). The server the shell started is the exit
 * handler's (handleServerExit): it restarts that one.
 */
async function onLinkClosed(origin: string, replaced: boolean): Promise<void> {
  if (link?.origin === origin) link = null;
  if (quitting || draining) return;
  if (replaced) {
    logLine("[shell] another desktop app linked to this server; not relinking");
    return;
  }
  if (server !== null) {
    if (server.origin === origin) await relinkLater(origin);
    return;
  }
  const root = shellDataRoot;
  if (root === null) return;
  const lock = await liveServerLock(root);
  if (lock !== null && appOriginFor(lock.port) === origin) {
    await relinkLater(origin);
    return;
  }
  await reResolve(root, { graceForReturn: true });
}

async function relinkLater(origin: string): Promise<void> {
  const wait = Math.min(LINK_RETRY_MAX_MS, restartDelayMs(linkFailures));
  linkFailures += 1;
  await new Promise((resolve) => setTimeout(resolve, wait));
  if (quitting || draining || link !== null || appOrigin !== origin) return;
  linkTo(origin);
}

/** Chooses a server again (once at a time) and points the window at it. */
function reResolve(root: string, opts: { graceForReturn: boolean }): Promise<void> {
  resolving ??= (async () => {
    try {
      if (opts.graceForReturn) {
        logLine("[shell] the server went away; waiting for it to come back");
        const back = await waitForServerLock({
          lock: () => liveServerLock(root),
          now: Date.now,
          sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
        });
        if (quitting || draining) return;
        if (back !== null) {
          useServer({ pid: back.pid, port: back.port }, appOriginFor(back.port));
          return;
        }
      }
      await ensureServerOrAsk(root);
    } catch (err) {
      fatal("The server could not be reached or started.", err);
    } finally {
      resolving = null;
    }
  })();
  return resolving;
}

/**
 * Points the window at a server, whoever started it: the same sign-in and the same link either
 * way. A window already on that origin keeps its page.
 */
function useServer(holder: OtherServer, origin: string): void {
  const moved = appOrigin !== origin;
  appOrigin = origin;
  currentServer = holder;
  appMenuBar?.refresh();
  linkTo(origin);
  // A window already up shows the server from here; a new one closes the start window once it
  // is on screen (createWindow).
  if (win !== null) closeStartWindow();
  void signInFromDataRoot().then(() => {
    // Either way the window opens on the app root: signed in it goes straight into the App, and
    // otherwise the App sends it to the sign-in page the dialog has just explained. The attempt
    // is recorded with that URL, so arriving there does not buy a second one.
    const landing = `${origin}/`;
    signInGuard.tried(landing);
    if (win === null) {
      if (!quitting && !draining) createWindow(landing);
    } else if (moved) {
      void win.loadURL(landing);
    }
  });
}

/** This installation, when the app is packaged; an unpackaged run has none to compare. */
function installScope() {
  return app.isPackaged
    ? installScopeOf({ platform: process.platform, execPath: process.execPath, env: process.env })
    : null;
}

/** What the server at `lock` reports as its version, asked with the shell's credential. */
async function serverVersion(lock: LockHolder): Promise<string | null> {
  const credential = shellCredential();
  if (credential === null) return null;
  try {
    const res = await fetch(`${appOriginFor(lock.port)}/api/version`, {
      headers: { cookie: credential },
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { version?: unknown };
    return typeof body.version === "string" ? body.version : null;
  } catch {
    return null;
  }
}

const realSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * 「有就连、没有才起」: connect to the server holding the data root, or start one. A stale
 * process of this installation (running code an update has since replaced) is stopped first.
 */
async function ensureServer(dataRoot: string): Promise<void> {
  const choice = await chooseServer({
    lock: () => liveServerLock(dataRoot),
    scope: installScope(),
    processOf: async (pid) =>
      (await listProcesses({ platform: process.platform })).find((p) => p.pid === pid) ?? null,
    serverVersion,
    appVersion: app.getVersion(),
  });
  if (choice.kind === "connect") {
    logLine(
      `[shell] connecting to the server at ${appOriginFor(choice.lock.port)} (pid ${choice.lock.pid})`,
    );
    useServer(choice.lock, appOriginFor(choice.lock.port));
    return;
  }
  if (choice.kind === "replace") {
    logLine(
      `[shell] the server pid ${choice.lock.pid} runs version ${choice.version} of this ` +
        `installation (the app is ${app.getVersion()}); stopping it: ${choice.command}`,
    );
    const stopped = await stopLockHolder(
      {
        platform: process.platform,
        shutdownServer: (lock) => requestServerShutdown(appOriginFor(lock.port), shellCredential()),
        signal: signalProcess,
        forceKill: taskkill,
        alive: processAlive,
        now: Date.now,
        sleep: realSleep,
        log: logLine,
      },
      choice.lock,
    );
    if (!stopped) {
      logLine(`[shell] pid ${choice.lock.pid} would not stop; connecting to it instead`);
      useServer(choice.lock, appOriginFor(choice.lock.port));
      return;
    }
  }
  await startOwnServer(dataRoot);
}

/** How long a start may take before the start window shows: an ordinary start never flashes it. */
const START_WINDOW_DELAY_MS = 800;

/** The start window, opened if there is none (start-window.ts). */
function startWindowFor(): StartWindow {
  startWindow ??= openStartWindow({
    appName: app.name,
    locale: trayLocale,
    iconPath: resolveWindowIcon(app.getAppPath(), process.platform),
    pageIconPath: path.join(app.getAppPath(), ...WINDOW_ICON_RELPATH),
    logFile: desktopLogFile(),
    openLog: () => {
      const file = desktopLogFile();
      if (file === null) return;
      void shell.openPath(file).then((error) => {
        if (error !== "") shell.showItemInFolder(file);
      });
    },
    quit: () => app.quit(),
    showAfterMs: START_WINDOW_DELAY_MS,
  });
  return startWindow;
}

function closeStartWindow(): void {
  startWindow?.close();
  startWindow = null;
}

/**
 * ensureServer, with a failed start of the shell's own server answered in the start window
 * rather than ended in an error box (#2194): the failure is logged and shown — what happened,
 * the step, the server's last lines, the log's path — and Retry chooses a server again (the
 * process that failed is already stopped, so the data root is free). False when the answer was
 * Quit. Anything other than a failed start propagates.
 */
async function ensureServerOrAsk(dataRoot: string): Promise<boolean> {
  for (;;) {
    try {
      await ensureServer(dataRoot);
      return true;
    } catch (err) {
      if (!(err instanceof ServerStartFailure) || quitting || draining) throw err;
      logLine(`[shell] ${err.message}`);
      const answer = await startWindowFor().fail(err);
      if (answer === "quit") {
        closeStartWindow();
        app.quit();
        return false;
      }
      logLine("[shell] starting the server again, as asked");
    }
  }
}

/** Starts (or restarts) the server this shell owns, and points the window at it. */
async function startOwnServer(dataRoot: string): Promise<void> {
  const webDist = webDistFor({
    isPackaged: app.isPackaged,
    appPath: app.getAppPath(),
    env: process.env,
  });
  // Checked here, not left to the server: a server with nothing to serve still starts,
  // and the window would open on a 404 with no line in the log naming the directory.
  if (webDist !== null && !fs.existsSync(webDistEntry(webDist))) {
    throw new Error(
      `The Web App is missing: ${webDistEntry(webDist)} does not exist. ` +
        `This build was packed without the web assets, or PENGUIN_WEB_DIST points elsewhere.`,
    );
  }
  // A launch, with nothing on screen yet: the start window stands in until the main window
  // shows. A restart later on gets one only if it fails (ensureServerOrAsk).
  if (win === null && appOrigin === null) startWindowFor();
  const started = await startEmbeddedServer({
    dataRoot,
    webDist,
    cliEntry: embeddedCliEntry({
      isPackaged: app.isPackaged,
      appPath: app.getAppPath(),
      env: process.env,
    }),
    profile,
    portFile: path.join(app.getPath("userData"), "server-port"),
    preferredPortFile: path.join(app.getPath("userData"), "preferred-port"),
    log: (chunk, stream) => logServerOutput(stream, chunk),
    onStep: (step) => startWindow?.step(step),
  });
  server = started;
  // A run that stays up for a minute is healthy: reset the restart budget so a crash
  // days later starts a fresh 1s/2s/4s ladder instead of hitting the cap immediately.
  const healthyTimer = setTimeout(() => {
    restartAttempts = 0;
  }, 60_000);
  started.child.on("exit", (code) => {
    clearTimeout(healthyTimer);
    void handleServerExit(dataRoot, started, code);
  });
  const port = Number(new URL(started.origin).port);
  useServer({ pid: started.child.pid ?? 0, port }, started.origin);
}

/** Unexpected death of the shell's own server: restart with backoff; give up with an error dialog at the cap. */
async function handleServerExit(
  dataRoot: string,
  exited: EmbeddedServer,
  code: number,
): Promise<void> {
  if (server === exited) server = null;
  if (quitting || draining) {
    logLine(`[shell] server exited (code ${code})`);
    return;
  }
  if (restartAttempts >= MAX_SERVER_RESTARTS) {
    fatal(`The embedded server keeps exiting (last exit code ${code}).`, "Giving up.");
    return;
  }
  const wait = restartDelayMs(restartAttempts);
  restartAttempts += 1;
  logLine(`[shell] server exited (code ${code}); restarting in ${wait}ms`);
  await new Promise((resolve) => setTimeout(resolve, wait));
  if (quitting || draining) return;
  // Chosen again rather than restarted outright: something else may hold the root by now.
  await reResolve(dataRoot, { graceForReturn: false });
}

/** False when a failed start was answered with Quit: the app is leaving. */
async function boot(): Promise<boolean> {
  // Explicit PENGUIN_HOME wins; otherwise the release profile shares the CLI's data root
  // and the dev profile takes the repo's dev root (the rule, and why, live in app-identity.ts).
  const dataRoot = desktopDataRoot({
    envHome: process.env.PENGUIN_HOME,
    profile,
    homedir: os.homedir(),
    releaseRoot: resolveRoot,
  });
  shellDataRoot = dataRoot;
  if (profile === "dev") {
    logLine(`[shell] dev instance '${app.name}' on data root ${dataRoot}`);
  }
  return ensureServerOrAsk(dataRoot);
}

// --- updating ----------------------------------------------------------------

/**
 * The install gate (updater.ts): before the files are replaced, close the windows and stop every
 * process of this installation (install-gate.ts). When the update does not go ahead — the user
 * kept unsaved edits, a process would not stop, the swap itself failed — the app comes back:
 * the window reopens and the shell chooses a server again.
 */
function wireInstallGate(): void {
  const comeBack = (): void => {
    draining = false;
    quitting = false;
    const root = shellDataRoot;
    if (root === null) return;
    if (link === null && server === null) void reResolve(root, { graceForReturn: false });
    else showMainWindow();
  };
  setInstallGate({
    prepare: async () => {
      if (draining) return false;
      // The restart stops whichever server of this installation is running, started here or not.
      if (appOrigin !== null && !(await agreesToLeave(appOrigin, "update"))) return false;
      draining = true;
      // The windows close for real rather than into the tray (hidesOnClose).
      quitting = true;
      const root = shellDataRoot;
      const outcome = await prepareInstall({
        closeWindows: () => {
          for (const w of BrowserWindow.getAllWindows()) w.close();
        },
        openWindows: () => BrowserWindow.getAllWindows().length,
        // "Keep editing" at a window's prompt calls the quit off (afterUnloadAnswer).
        keptEditing: () => !quitting,
        stopOwnServer: async () => {
          link?.close();
          link = null;
          const running = server;
          server = null;
          if (running !== null) await stopEmbeddedServer(running, shellCredential);
        },
        drain: () =>
          drainInstall({
            platform: process.platform,
            scope: installScopeOf({
              platform: process.platform,
              execPath: process.execPath,
              env: process.env,
            }),
            list: () => listProcesses({ platform: process.platform }),
            ownPids: () => new Set([process.pid, ...app.getAppMetrics().map((m) => m.pid)]),
            serverLock: () => (root === null ? Promise.resolve(null) : liveServerLock(root)),
            shutdownServer: (lock) =>
              requestServerShutdown(appOriginFor(lock.port), shellCredential()),
            signal: signalProcess,
            forceKill: taskkill,
            alive: processAlive,
            now: Date.now,
            sleep: realSleep,
            log: logLine,
          }),
        showBlocked: (blockers) => {
          const text = drainFailureText(blockers);
          dialog.showErrorBox(app.name, `${text.message}\n\n${text.detail}`);
        },
        now: Date.now,
        sleep: realSleep,
        log: logLine,
      });
      if (outcome === "ready") return true;
      comeBack();
      return false;
    },
    restore: comeBack,
  });
}

// --- app lifecycle ---------------------------------------------------------

/** What a quit still has to do with every window closed; `hardEnd`: the process ends itself after. */
async function lastSteps(running: EmbeddedServer | null, hardEnd: boolean): Promise<void> {
  if (running !== null) await stopEmbeddedServer(running, shellCredential);
  if (!hardEnd) return;
  if (await allOnDisk()) endAtQuit(app);
  else logLine("[shell] not all of it is on the disk yet, so Electron ends the app");
}

function useInstalledProfile(): boolean {
  if (profile !== "release" || process.platform !== "win32") return true;
  try {
    const base = installedWindowsDataLocation();
    if (base) {
      const directory = path.join(base, "desktop");
      app.setPath("userData", directory);
      app.setPath("sessionData", directory);
    }
    return true;
  } catch (error) {
    dialog.showErrorBox(app.name, error instanceof Error ? error.message : String(error));
    return false;
  }
}

if (!useInstalledProfile() || !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  // The log file is this instance's from here: a second launch quits above without touching it.
  const logFile = startDesktopLog(path.join(app.getPath("userData"), "logs", "desktop.log"));
  logLine(
    `[shell] ${app.name} ${app.getVersion()} starting (Electron ${process.versions.electron}, ` +
      `${process.platform} ${process.arch}, ${Math.round(os.totalmem() / 2 ** 30)} GB memory); log ${logFile}`,
  );

  app.on("second-instance", () => showMainWindow());

  storeWhenWindowsClose(app);

  // Every renderer and child process that dies says so in the log: the app window's page (which
  // the window then reloads), a browser tab's, DevTools', the GPU process, the embedded server.
  app.on("render-process-gone", (_event, contents, details) => {
    logLine(
      `[shell] ${rendererGoneLine({
        type: contents.getType(),
        id: contents.id,
        url: contents.getURL(),
        reason: details.reason,
        exitCode: details.exitCode,
      })}`,
    );
  });
  app.on("child-process-gone", (_event, details) => {
    logLine(
      `[shell] ${childGoneLine({
        type: details.type,
        reason: details.reason,
        exitCode: details.exitCode,
        ...(details.serviceName !== undefined ? { serviceName: details.serviceName } : {}),
        ...(details.name !== undefined ? { name: details.name } : {}),
      })}`,
    );
  });
  app.on("window-all-closed", () => {
    // An update closes every window on purpose and quits only once everything of the
    // installation is stopped (wireInstallGate) — or comes back if it is not.
    if (draining) return;
    // macOS keeps the app alive in the Dock; elsewhere closing the window quits.
    if (process.platform !== "darwin") app.quit();
  });

  // Dock click: the window may be hidden in the tray rather than gone, so show before recreate.
  // With some other window on screen macOS brings that forward by itself, and the main window
  // stays where the user put it away.
  app.on("activate", (_event, hasVisibleWindows) => {
    if (!hasVisibleWindows) showMainWindow();
  });

  // Quit path, in two steps. before-quit — or, for an update's restart, the updater's own
  // announcement, which on macOS comes INSTEAD of it until every window is gone — only marks
  // the app as leaving, so the window's close is a real close rather than a hide into the tray;
  // the window may still refuse (a page with unsaved edits asks first, and "keep editing" calls
  // the quit off). Before either, a quit that would cut an answer off asks (quit-question.ts), and
  // is held until it is agreed to. will-quit comes only once every window has closed: the tray goes, the
  // link closes, the server this shell started is stopped gracefully (shutdown endpoint → kill),
  // and the quit is asked for again, which then passes through with nothing left to stop. A
  // server someone else started keeps running: the app is only one of its clients. On macOS the
  // process then ends itself (last-step.ts).
  const agreed = quitGate({
    agrees: () => (server === null ? Promise.resolve(true) : agreesToLeave(server.origin, "quit")),
    quit: () => app.quit(),
    log: logLine,
  });
  // Only the server this shell started stops with it; the second pass finds it stopped.
  const mayLeave = (): boolean => server === null || agreed();
  onLeaving(app, electronUpdater, mayLeave, () => {
    quitting = true;
    // Its close would ask to quit again: it goes outright.
    closeStartWindow();
  });
  app.on("will-quit", (event) => {
    // Nulling the tray keeps the second pass (after the stop) from destroying it twice.
    tray?.dispose();
    tray = null;
    link?.close();
    link = null;
    // A log-out waits for the server this shell started, and up to a second more for the disk. With
    // nothing to stop it is not held at all.
    const hardEnd = mayEndHard({ platform: process.platform, updating: draining });
    if (stopPromise === null && (server !== null || (hardEnd && !leave.systemIsLeaving()))) {
      event.preventDefault();
      const running = server;
      server = null;
      stopPromise = lastSteps(running, hardEnd)
        .catch((err: unknown) => logLine(`[shell] the last steps of the quit: ${String(err)}`))
        // Never from within this event: Electron would not hear it, and the app would stay.
        .finally(() => setImmediate(() => app.quit()));
      return;
    }
    stopDesktopLog();
  });

  void app.whenReady().then(() =>
    (async () => {
      // The page's last light/dark choice, before any window is built: macOS draws the
      // window's material in it (window-appearance.ts).
      nativeTheme.themeSource = readWindowAppearance(app.getPath("userData"));
      rowCenter = readWindowRow(app.getPath("userData"));
      // GUI launches on macOS/Linux miss the login shell's exports (model API keys for
      // core's env fallback, the PATH the agent shell needs). Import them fill-missing
      // before anything reads process.env — boot() resolves PENGUIN_HOME from it, and
      // the forked server inherits it (#351).
      await applyLoginShellEnv({
        platform: process.platform,
        env: process.env,
        shell: process.env.SHELL,
        log: (line) => logLine(`[shell] ${line}`),
      });
      // Windows: this profile's AUMID becomes a toast sender under HKCU (see win-aumid.ts).
      // Not awaited: startup never waits on reg.exe, and a failed or hung write only logs.
      void registerWindowsAumid({
        platform: process.platform,
        env: process.env,
        appUserModelId: identity.appUserModelId,
        displayName: identity.name,
        iconPath: resolveWindowIcon(app.getAppPath(), process.platform),
        log: (line) => logLine(`[shell] ${line}`),
      });
      // A log-out, a restart or a shutdown of the system, told before the quit it brings. Windows
      // ends a session without a quit, so there is nothing to ask there.
      if (process.platform !== "win32") powerMonitor.on("shutdown", () => leave.systemLeaves());
      // The window bridge's handlers: the one IPC channel an app window has, open to its own
      // page alone (window-controls.ts).
      installWindowControls(ipcMain, () => appWindows, logLine);
      // A conversation has finished: one notification, whichever windows' pages report it.
      installNotices(ipcMain, {
        ownPage: (event) => ownAppPage(event, "notice"),
        watched: () => frontAppWindow() !== null,
        windows: () => [...appWindows].sort((a, b) => +b.isVisible() - +a.isVisible()),
        pathOf: appPathOf,
        raise: raiseNotification,
        bringForward: (target) => (target === win ? showMainWindow() : bringToFront(target)),
        openInMain: openConversationInMain,
        trial: tryNotification,
        openSettings: () => {
          const url = notificationSettingsUrl(process.platform, identity.appUserModelId);
          if (url === null) return;
          shell.openExternal(url).catch((err: unknown) => {
            logLine(`[shell] the notification settings could not be opened: ${String(err)}`);
          });
        },
        now: Date.now,
      });
      // The page's say over the macOS material and where the traffic lights sit (window-material.ts).
      materialPage = installWindowMaterial(
        ipcMain,
        () => appWindows,
        nativeTheme,
        process.platform,
        logLine,
        (appearance) => {
          try {
            writeWindowAppearance(app.getPath("userData"), appearance);
          } catch (err) {
            logLine(`[shell] the window appearance could not be saved: ${String(err)}`);
          }
        },
        (centerY) => {
          if (centerY === rowCenter) return;
          rowCenter = centerY;
          try {
            writeWindowRow(app.getPath("userData"), centerY);
          } catch (err) {
            logLine(`[shell] the top row's place could not be saved: ${String(err)}`);
          }
        },
      );
      // Downloads in the app's session, listed in the page's download panel (shell-downloads.ts).
      installShellDownloads({ session, ipcMain, app, shell }, () => win, logLine, fs.existsSync);
      // Before boot, and whatever the window is doing: the icon is there for as long as the
      // app runs. Its menu's navigation entries tolerate an origin that is not resolved yet,
      // and the close-to-tray preference has to be in hand before the first window close can
      // happen.
      const trayPrefs = readTrayPrefs(app.getPath("userData"));
      showTrayIcon = trayPrefs.showTrayIcon;
      // Nothing has reported a language yet on a first launch, so the device decides — the
      // same rule the Web App applies to its own "follow the system" default.
      trayLocale = trayPrefs.locale ?? resolveTrayLocale(app.getLocale());
      openTray();
      // What the App's pages answer of the menu bar's entries, and with which keys: from the App's
      // own page in a window of the App, and from nothing else such a window may come to show.
      menuCommands = installMenuCommands(ipcMain, {
        ownPage: (event) => ownAppPage(event, "menu message"),
        changed: () => {
          appMenuBar?.refresh();
        },
        now: Date.now,
      });
      // The application menu, in the language settled just above.
      // The install item is the release profile's, like the per-launch repair below: the
      // `penguin` command has one owner, and a `--dev` instance of the same install would
      // rewrite it and record having done so in its own userData.
      appMenuBar = installAppMenu({
        includeCliInstall: profile === "release" && currentCliInstallKind() !== null,
        onInstallCli: () => void installCliCommand(win),
        onNewWindow: () => newAppWindow(),
        onCommand: runMenuCommand,
        locale: () => trayLocale,
        keys: () => menuCommands?.keys() ?? new Map(),
        enabled: menuCommandEnabled,
        canOpenWindow: () => appOrigin !== null,
      });
      app.on("browser-window-focus", () => appMenuBar?.refresh());
      app.on("browser-window-blur", () => appMenuBar?.refresh());
      initUpdater(() => win);
      wireInstallGate();
      // Every updater fold goes to whichever server is linked; a link that comes up later gets
      // the current status pushed with the rest of the shell's state (pushShellState).
      onUpdaterStatus((status) => link?.send(updaterStatusMessage(status)));
      if (!(await boot())) return;
      // Install or repair the bundled 'penguin' command. Runs every launch: that is what
      // carries it across an update and repairs a link a moved app left dangling. Only the
      // release profile does it — a `--dev` instance of the same install has nothing of
      // its own to link, and one owner keeps the link from being rewritten twice. It never
      // elevates (an install that needs root waits for the person: the menu item or the
      // page's banner), and every recorded outcome re-announces the offers so the banner
      // follows it. Skipped in smoke mode: an automated run leaves the machine's PATH alone.
      onCliCommandRecorded(() => link?.send(hostCommandsFrame()));
      if (profile === "release" && process.env.PENGUIN_DESKTOP_SMOKE !== "1") {
        await ensureCliCommand();
      }
    })().catch((err) => fatal(`${app.name} failed to start.`, err)),
  );
}

// --- smoke hook ------------------------------------------------------------

/** Render-settle delay before sampling the page in smoke mode. */
const SMOKE_SETTLE_MS = 2500;

function armSmokeProbe(target: BrowserWindow): void {
  if (process.env.PENGUIN_DESKTOP_SMOKE !== "1") return;
  target.webContents.once("did-finish-load", () => {
    setTimeout(() => {
      void (async () => {
        try {
          const result = {
            title: target.webContents.getTitle(),
            url: target.webContents.getURL(),
            origin: appOrigin,
            embedded: server !== null,
          };
          const shot = process.env.PENGUIN_DESKTOP_SMOKE_SHOT;
          if (shot) {
            const image = await target.webContents.capturePage();
            const { writeFileSync } = await import("node:fs");
            writeFileSync(shot, image.toPNG());
          }
          process.stdout.write(`DESKTOP-SMOKE-RESULT ${JSON.stringify(result)}\n`);
        } catch (err) {
          process.stdout.write(`DESKTOP-SMOKE-RESULT ${JSON.stringify({ error: String(err) })}\n`);
        } finally {
          app.quit();
        }
      })();
    }, SMOKE_SETTLE_MS);
  });
}
