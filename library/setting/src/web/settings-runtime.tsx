/**
 * The Settings route's runtime, mounted once beside every page (`WebAppModule.layers`):
 *
 * - it answers `requestSettings` (lib/settings-request.ts) by navigating to the place a request
 *   names — the account menu's row, ⌘, (the `settings.open` command), a page's link, a plugin;
 * - it tells the visit (settings-visit.ts) every address, so leaving (Esc, the sidebar's Back)
 *   returns to the last one outside Settings and the page's back and forward buttons know whether
 *   there is anywhere to go, after a reload too;
 * - it remembers the last category opened in this visit, which a request naming no page opens.
 */
import { useEffect, useSyncExternalStore } from "react";
import { useLocation, useNavigate, useNavigationType, type NavigateFunction } from "react-router";
import {
  fullScreenEntry,
  isSettingsPath,
  onCommand,
  onSettingsRequest,
  requestSettings,
} from "@prismshadow/penguin-web/internal";
import { settingsVisit } from "./settings-visit";

let lastCategory: string | null = null;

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
  return settingsVisit.returnPath();
}

/** Leaves Settings for exactly what stood there: an app in full screen is so again. */
export function leaveSettings(navigate: NavigateFunction): void {
  const full = settingsVisit.returnFullScreen();
  void navigate(settingsVisit.returnPath(), full ?? {});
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
  return useSyncExternalStore(settingsVisit.subscribe, settingsVisit.history);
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
    pageEntry(location.pathname, location.key);
    settingsVisit.arrive({
      path: here,
      outside: !isSettingsPath(location.pathname),
      fullScreen: fullScreenEntry(location),
      entry: location.key,
      index: historyIndex(),
      push: action === "PUSH",
    });
  }, [here, location.pathname, location.key, action]);
  return null;
}
