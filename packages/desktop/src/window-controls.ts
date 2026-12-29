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

/** The channels, one per control, plus two states, maximized and full screen: question and change. */
export const WINDOW_CONTROL_CHANNEL = {
  minimize: "penguin-window:minimize",
  toggleMaximize: "penguin-window:toggle-maximize",
  close: "penguin-window:close",
  isMaximized: "penguin-window:is-maximized",
  maximizedChanged: "penguin-window:maximized-changed",
  isFullScreen: "penguin-window:is-full-screen",
  fullScreenChanged: "penguin-window:full-screen-changed",
} as const satisfies Record<
  WindowControlAction | "isMaximized" | "maximizedChanged" | "isFullScreen" | "fullScreenChanged",
  string
>;

/** The part of a BrowserWindow the bridge drives. */
export interface ControlledWindow {
  readonly webContents: { send(channel: string, ...args: unknown[]): void };
  isDestroyed(): boolean;
  isMaximized(): boolean;
  isFullScreen(): boolean;
  minimize(): void;
  maximize(): void;
  unmaximize(): void;
  close(): void;
  on(
    event: "maximize" | "unmaximize" | "enter-full-screen" | "leave-full-screen",
    listener: () => void,
  ): unknown;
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
 * the moment a message arrives.
 */
export function installWindowControls(
  ipc: WindowControlIpc,
  windows: () => Iterable<ControlledWindow>,
  log: (line: string) => void,
): void {
  const ownWindow = (event: WindowControlEvent): ControlledWindow | null =>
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
  ipc.handle(
    WINDOW_CONTROL_CHANNEL.isMaximized,
    (event) => ownWindow(event)?.isMaximized() ?? false,
  );
  ipc.handle(
    WINDOW_CONTROL_CHANNEL.isFullScreen,
    (event) => ownWindow(event)?.isFullScreen() ?? false,
  );
}

/**
 * Tells the window's page each time it is maximized or restored, so its button can follow, and
 * each time it goes into full screen or out of it, where macOS takes the traffic lights away.
 */
export function reportWindowState(target: ControlledWindow): void {
  const report = (channel: string, state: boolean) => () => {
    if (!target.isDestroyed()) target.webContents.send(channel, state);
  };
  const { maximizedChanged, fullScreenChanged } = WINDOW_CONTROL_CHANNEL;
  target.on("maximize", report(maximizedChanged, true));
  target.on("unmaximize", report(maximizedChanged, false));
  target.on("enter-full-screen", report(fullScreenChanged, true));
  target.on("leave-full-screen", report(fullScreenChanged, false));
}
