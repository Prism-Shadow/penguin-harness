/**
 * The preload of a window New Window opens: the application menu's bridge (menu-bridge.ts), the
 * notifications' (notice-bridge.ts) and nothing else. Such a window keeps the system's title bar,
 * so it has no use for the rest of what the main window's preload carries (preload.ts), and the
 * page reads that bridge's absence so.
 */
import { contextBridge, ipcRenderer } from "electron";
import { menuBridge } from "./menu-bridge.js";
import { noticeBridge } from "./notice-bridge.js";

contextBridge.exposeInMainWorld("penguinMenu", menuBridge(ipcRenderer));
contextBridge.exposeInMainWorld("penguinNotices", noticeBridge(ipcRenderer));
