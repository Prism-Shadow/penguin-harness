/** The Settings page and every open message box share the account's send key. */
import { createStore, useStore } from "zustand";
import { watchCached, writeCached } from "./account-sync/cache";
import { SEND_SHORTCUT_KEY } from "./account-sync/prefs";
import { currentPlatform } from "./shortcuts/platform";
import type { Chord } from "./shortcuts/types";

export type SendShortcut = "enter" | "mod-enter";

function readSendShortcut(): SendShortcut {
  try {
    return localStorage.getItem(SEND_SHORTCUT_KEY) === "mod-enter" ? "mod-enter" : "enter";
  } catch {
    return "enter";
  }
}

const shortcut = createStore<SendShortcut>(readSendShortcut);
watchCached(SEND_SHORTCUT_KEY, () => shortcut.setState(readSendShortcut()));

export function useSendShortcut(): SendShortcut {
  return useStore(shortcut);
}

export function setSendShortcut(next: SendShortcut): void {
  shortcut.setState(next);
  try {
    writeCached(SEND_SHORTCUT_KEY, next);
  } catch {
    // Blocked storage still lets this tab keep Enter from submitting a draft.
  }
}

/** The same as a chord, for its keys to be drawn. */
export function sendShortcutChord(value: SendShortcut): Chord {
  return { code: "Enter", mod: value === "mod-enter", ctrl: false, alt: false, shift: false };
}

export function sendShortcutLabel(value: SendShortcut): string {
  if (value === "enter") return "Enter";
  return currentPlatform() === "mac" ? "⌘Enter" : "Ctrl+Enter";
}

export function newlineShortcutLabel(value: SendShortcut): string {
  return value === "enter" ? "Shift+Enter" : "Enter";
}
