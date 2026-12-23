/**
 * The desktop app's menu bar, as the page serves it: which commands the page answers and with which
 * keys, and running the one that was chosen.
 *
 * The keymap stays the one definition of a shortcut (lib/shortcuts/): the menu shows what the page
 * reports from it, and reports again whenever a binding or the keyboard layout changes, so a key
 * set in Settings › Keyboard is the key beside the menu's entry a moment later. An entry chosen
 * with the pointer runs the same handler the key runs.
 *
 * The shell's windows of the App carry the bridge (`window.penguinMenu`,
 * packages/desktop/src/menu-bridge.ts). A browser has none, nor has an older desktop app, and there
 * this does nothing. On Windows and Linux the shell keeps no entry for these commands and simply
 * does not ask.
 */
import { useEffect } from "react";
import { subscribeDock } from "@prismshadow/penguin-library-session/web/dock/dock-state";
import { chordAccelerator } from "../lib/shortcuts/accelerator";
import { runMenuCommand } from "../lib/shortcuts/dispatcher";
import { currentPlatform } from "../lib/shortcuts/platform";
import { SHORTCUT_COMMANDS } from "../lib/shortcuts/registry";
import { bindingOf, keyboardLayout, subscribeKeymap } from "../lib/shortcuts/store";
import type { CommandId } from "../lib/shortcuts/types";
import {
  checkDockTabInFront,
  hasDockTabInFront,
  subscribeDockTabInFront,
} from "../lib/dock-tab-in-front";

/** What the shell's preload hands the page. */
export interface MenuBridge {
  /** The commands the page answers now, each with its key as an Electron accelerator, or null. */
  setKeys(keys: Record<string, string | null>): void;
  /** Calls `listener` with each command chosen in the menu; `byKey`: by the entry's key. */
  onCommand(listener: (id: string, byKey: boolean) => void): () => void;
}

/** The bridge, in a window of the desktop app; null anywhere else. */
function shellMenuBridge(): MenuBridge | null {
  if (typeof window === "undefined") return null;
  const bridge = (window as unknown as { penguinMenu?: Partial<MenuBridge> }).penguinMenu;
  return typeof bridge?.setKeys === "function" && typeof bridge.onCommand === "function"
    ? (bridge as MenuBridge)
    : null;
}

/** Commands of a focus scope (the terminal's, an editor's) belong to that surface, not to a menu. */
const MENU_COMMANDS = SHORTCUT_COMMANDS.filter((cmd) => cmd.scope === "global");

/** Commands the page answers only at times: the menu has an entry for one while it does. */
function answered(id: CommandId): boolean {
  return id !== "dock.closeTab" || hasDockTabInFront();
}

function menuKeys(): Record<string, string | null> {
  const platform = currentPlatform();
  return Object.fromEntries(
    MENU_COMMANDS.filter(({ id }) => answered(id)).map(({ id }) => {
      const chord = bindingOf(id);
      return [id, chord === null ? null : chordAccelerator(chord, platform, keyboardLayout())];
    }),
  );
}

/** Serves the menu until the returned function is called, which leaves it with nothing to run. */
export function serveDesktopMenu(bridge: MenuBridge): () => void {
  const report = () => bridge.setKeys(menuKeys());
  report();
  const stopReporting = subscribeKeymap(report);
  const stopFollowing = subscribeDockTabInFront(report);
  // The panel draws in the same turn as its store changes; what is in front is read after that.
  const stopWatchingTabs = subscribeDock(() => setTimeout(checkDockTabInFront, 0));
  const stopListening = bridge.onCommand((id, byKey) => {
    const command = MENU_COMMANDS.find((cmd) => cmd.id === id);
    // Nothing took it: what the menu knows of the page may be old.
    if (command !== undefined && !runMenuCommand(command.id, byKey)) report();
  });
  return () => {
    stopReporting();
    stopFollowing();
    stopWatchingTabs();
    stopListening();
    bridge.setKeys({});
  };
}

/** Mounted with the app's layout, whose commands these are: signed out, there is nothing to run. */
export function useDesktopMenu(): void {
  useEffect(() => {
    const bridge = shellMenuBridge();
    return bridge === null ? undefined : serveDesktopMenu(bridge);
  }, []);
}
