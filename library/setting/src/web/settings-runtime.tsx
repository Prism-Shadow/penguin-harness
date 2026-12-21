/**
 * The Settings route's runtime, mounted once beside every page (`WebAppModule.layers`):
 *
 * - it answers `requestSettings` (lib/settings-request.ts) by navigating to the place a request
 *   names — the account menu's row, ⌘, (the `settings.open` command), a page's link, a plugin;
 * - it remembers the last address outside Settings, so leaving (Esc, the sidebar's Back) returns
 *   there, and the last category opened in this visit, which a request naming no page opens;
 * - it keeps the history position, so the page's back and forward buttons know whether there is
 *   anywhere to go.
 *
 * Nothing here is stored: a reload starts over (the address itself still says where Settings is).
 */
import { useEffect, useSyncExternalStore } from "react";
import { useLocation, useNavigate, useNavigationType } from "react-router";
import {
  isSettingsPath,
  onCommand,
  onSettingsRequest,
  requestSettings,
} from "@prismshadow/penguin-web/internal";

let returnPath = "/";
let lastCategory: string | null = null;
/** The history entry on screen, and the furthest one forward can reach. */
let historyAt = 0;
let historyEnd = 0;
const listeners = new Set<() => void>();
const emit = () => {
  for (const fn of listeners) fn();
};

let entryPath: string | null = null;
let entryKey = "";

/**
 * The history entry a page was entered by: the key of the entry where the pathname last changed.
 * A move that keeps the pathname (a search result's jump to a row on the page on screen, a hash)
 * keeps the entry, so the page's icon does not play again; leaving and coming back is a new one.
 */
export function pageEntry(pathname: string, key: string): string {
  if (pathname !== entryPath) {
    entryPath = pathname;
    entryKey = key;
  }
  return entryKey;
}

/** Where leaving Settings goes: the last address outside it. */
export function settingsReturnPath(): string {
  return returnPath;
}

/** The last category opened in this visit, if any. */
export function lastSettingsCategory(): string | null {
  return lastCategory;
}

export function rememberSettingsCategory(category: string): void {
  lastCategory = category;
}

/** Whether the history has an entry behind and ahead of the one on screen. */
export function useSettingsHistory(): { canBack: boolean; canForward: boolean } {
  const at = useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => historyAt * 1e6 + historyEnd,
  );
  const index = Math.floor(at / 1e6);
  return { canBack: index > 0, canForward: index < at % 1e6 };
}

/** The router's index of the entry on screen (React Router keeps it in history.state). */
function historyIndex(): number {
  const idx = (window.history.state as { idx?: unknown } | null)?.idx;
  return typeof idx === "number" ? idx : 0;
}

export function SettingsRuntime() {
  const navigate = useNavigate();
  const location = useLocation();
  const action = useNavigationType();

  useEffect(() => onSettingsRequest((path) => void navigate(path)), [navigate]);
  // ⌘, (the desktop app's default; rebindable in Settings › Keyboard).
  useEffect(() => onCommand("settings.open", () => requestSettings()), []);

  const here = `${location.pathname}${location.search}${location.hash}`;
  useEffect(() => {
    if (!isSettingsPath(location.pathname)) returnPath = here;
    pageEntry(location.pathname, location.key);
    const idx = historyIndex();
    historyAt = idx;
    // A new entry drops whatever was ahead of it; going back and forth keeps it.
    historyEnd = action === "PUSH" ? idx : Math.max(historyEnd, idx);
    emit();
  }, [here, location.pathname, location.key, action]);
  return null;
}
