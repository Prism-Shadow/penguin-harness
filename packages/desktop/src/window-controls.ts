/**
 * The main process's end of the window-controls bridge (preload.ts): what each message does to
 * the window it came from, and who may send it. Pure — the IPC object and the windows are handed
 * in — so it unit-tests under plain vitest with fakes of both.
 *
 * Only a page of the app's own windows may drive it (the main window, and those New Window
 * opens), and only its own window. Every other renderer of this app has no preload and so no way
 * to send these messages (preview and terminal windows, the built-in browser's guests), but the
 * check is made on every message all the same: a sender that is no app window's webContents is
 * refused and logged, and a question it asks is answered `false`.
 */
import type { WindowControlAction } from "./title-bar.js";

/**
 * The channels: one per control, one for a page that calls its window to the front, and the
 * maximized state's question and its change.
 */
export const WINDOW_CONTROL_CHANNEL = {
  minimize: "penguin-window:minimize",
  toggleMaximize: "penguin-window:toggle-maximize",
  close: "penguin-window:close",
  bringForward: "penguin-window:bring-forward",
  isMaximized: "penguin-window:is-maximized",
  maximizedChanged: "penguin-window:maximized-changed",
} as const satisfies Record<
  WindowControlAction | "bringForward" | "isMaximized" | "maximizedChanged",
  string
>;

/** The part of a BrowserWindow the bridge drives. */
export interface ControlledWindow {
  readonly webContents: { send(channel: string, ...args: unknown[]): void };
  isDestroyed(): boolean;
  isMaximized(): boolean;
  minimize(): void;
  maximize(): void;
  unmaximize(): void;
  close(): void;
  on(event: "maximize" | "unmaximize", listener: () => void): unknown;
}

/** An IPC message's event, as far as the bridge reads it. */
export interface WindowControlEvent {
  sender: unknown;
}

/** The part of `ipcMain` the bridge registers on. */
export interface WindowControlIpc {
  on(channel: string, listener: (event: WindowControlEvent) => void): unknown;
  handle(channel: string, listener: (event: WindowControlEvent) => unknown): unknown;
}

/**
 * The app window whose own page sent a message: null when another page did, which is logged, and
 * when there is no window left to act on, which is not.
 */
export function senderWindow<W extends { readonly webContents: unknown; isDestroyed(): boolean }>(
  windows: Iterable<W>,
  sender: unknown,
  what: string,
  log: (line: string) => void,
): W | null {
  // A destroyed window has no webContents left to read.
  const open = [...windows].filter((window) => !window.isDestroyed());
  const own = open.find((window) => window.webContents === sender) ?? null;
  if (own === null && open.length > 0)
    log(`[shell] refused a ${what} from a page of none of the app's windows`);
  return own;
}

/**
 * Registers the bridge's handlers, once for the app's life: `windows` gives the app's windows at
 * the moment a message arrives, and `bringForward` shows one of them whatever state it is in, the
 * tray included, where a page's own `window.focus()` does nothing.
 */
export function installWindowControls<W extends ControlledWindow>(
  ipc: WindowControlIpc,
  windows: () => Iterable<W>,
  bringForward: (target: W) => void,
  log: (line: string) => void,
): void {
  const ownWindow = (event: WindowControlEvent): W | null =>
    senderWindow(windows(), event.sender, "window control", log);
  const actions: Record<WindowControlAction, (target: ControlledWindow) => void> = {
    minimize: (target) => target.minimize(),
    toggleMaximize: (target) => (target.isMaximized() ? target.unmaximize() : target.maximize()),
    close: (target) => target.close(),
  };
  for (const action of Object.keys(actions) as WindowControlAction[]) {
    ipc.on(WINDOW_CONTROL_CHANNEL[action], (event) => {
      const target = ownWindow(event);
      if (target !== null) actions[action](target);
    });
  }
  ipc.on(WINDOW_CONTROL_CHANNEL.bringForward, (event) => {
    const target = ownWindow(event);
    if (target !== null) bringForward(target);
  });
  ipc.handle(
    WINDOW_CONTROL_CHANNEL.isMaximized,
    (event) => ownWindow(event)?.isMaximized() ?? false,
  );
}

/** Tells the window's page each time it is maximized or restored, so its button can follow. */
export function reportMaximized(target: ControlledWindow): void {
  const report = (maximized: boolean) => () => {
    if (!target.isDestroyed())
      target.webContents.send(WINDOW_CONTROL_CHANNEL.maximizedChanged, maximized);
  };
  target.on("maximize", report(true));
  target.on("unmaximize", report(false));
}
