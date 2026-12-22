/**
 * The page's end of the application menu, as the preloads hand it over: `window.penguinMenu`.
 *
 * - `setKeys(keys, idle)`: the page's commands, each with the key that runs it as an Electron
 *   accelerator, or null when it has none, and those of them that would do nothing now. The menu
 *   shows the keys and disables the entries that would do nothing.
 * - `onCommand(listener)`: an entry was chosen, with the mouse or, `byKey`, by a key the page left
 *   alone. Returns its own unsubscribe.
 *
 * Every window of the App has it: the main window (preload.ts) and the ones New Window opens
 * (second-window-preload.ts), so an entry acts on the window in front. Pure, the renderer's IPC is handed
 * in; what the shell does with the messages is in menu-commands.ts.
 */
import { MENU_CHANNEL } from "./menu-channel.js";

export interface MenuBridgeIpc {
  on(channel: string, listener: (event: unknown, ...args: unknown[]) => void): unknown;
  send(channel: string, ...args: unknown[]): void;
}

export interface MenuBridge {
  setKeys(keys: Record<string, string | null>, idle?: readonly string[]): void;
  onCommand(listener: (id: string, byKey: boolean) => void): () => void;
}

export function menuBridge(ipc: MenuBridgeIpc): MenuBridge {
  const listeners = new Set<(id: string, byKey: boolean) => void>();
  ipc.on(MENU_CHANNEL.run, (_event, id, byKey) => {
    if (typeof id !== "string") return;
    for (const listener of listeners) listener(id, byKey === true);
  });
  return {
    setKeys: (keys, idle = []) => ipc.send(MENU_CHANNEL.keys, keys, idle),
    onCommand: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
