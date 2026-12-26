/** The settings dialog and every open composer share the account's send key. */
import { createStore, useStore } from "zustand";
import { subscribeAccountApplied, writeCached } from "./account-sync/cache";
import { SEND_SHORTCUT_KEY } from "./account-sync/prefs";
import { currentPlatform } from "./shortcuts/platform";

export type SendShortcut = "enter" | "mod-enter";

function readSendShortcut(): SendShortcut {
  try {
    return localStorage.getItem(SEND_SHORTCUT_KEY) === "mod-enter" ? "mod-enter" : "enter";
  } catch {
    return "enter";
  }
}

const shortcut = createStore<SendShortcut>(readSendShortcut);
subscribeAccountApplied(() => shortcut.setState(readSendShortcut()));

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

export function sendShortcutLabel(value: SendShortcut): string {
  if (value === "enter") return "Enter";
  return currentPlatform() === "mac" ? "⌘+Enter" : "Ctrl+Enter";
}

export function newlineShortcutLabel(value: SendShortcut): string {
  return value === "enter" ? "Shift+Enter" : "Enter";
}
