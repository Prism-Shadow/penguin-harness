/**
 * Whether a key event holds the platform's command modifier (⌘ on macOS, Ctrl elsewhere), or any
 * command-like modifier at all. For a surface's fixed keys that are not app commands — the search
 * palette's ⌘Enter for a row's second action, and its Tab and arrows, which must not take a chord
 * meant for something else. It reads the modifiers here because this module is where the
 * platform's modifier mapping is allowed to be read.
 */
import { currentPlatform } from "./platform";
import type { Platform } from "./types";

type Mods = Pick<KeyboardEvent, "metaKey" | "ctrlKey">;

export function modHeld(event: Mods, platform: Platform = currentPlatform()): boolean {
  return platform === "mac" ? event.metaKey : event.ctrlKey;
}

export function commandKeyHeld(event: Mods): boolean {
  return event.metaKey || event.ctrlKey;
}
