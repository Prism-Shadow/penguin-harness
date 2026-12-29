/**
 * The decisions behind the floating dock launcher (dock-launcher.tsx): whether it shows, a
 * preference that follows the account, and how far down the ball rests, which stays in this
 * browser.
 */
import {
  LAUNCHER_HIDDEN_KEY,
  subscribeAccountApplied,
  writeCached,
} from "@prismshadow/penguin-web/internal";

/** localStorage key of the resting position: the ball's centre as a ratio of the body's height. */
export const LAUNCHER_Y_KEY = "penguin.dock.launcherY";
/** localStorage key of the put-it-away preference; only LAUNCHER_HIDDEN_ON counts as hidden. */
export { LAUNCHER_HIDDEN_KEY };
const LAUNCHER_HIDDEN_ON = "1";
const LAUNCHER_HIDDEN_OFF = "0";
/** Where the ball rests until the user moves it: centred on the body's height. */
export const DEFAULT_LAUNCHER_RATIO = 0.5;

export interface LauncherVisibility {
  /** The right dock occupies its edge (open — showing its tabs or its start page). */
  rightDockVisible: boolean;
  /** The bottom dock is open; below the breakpoint it is the surface both docks merge into. */
  bottomDockVisible: boolean;
  /** The right dock is open here and kept back for want of room (`isDockKeptBack`). */
  rightDockKeptBack: boolean;
  /** Below the desktop breakpoint the docks merge into one bottom surface. */
  narrow: boolean;
  /** The user put the launcher away (`penguin.dock.launcherHidden`). */
  hidden: boolean;
}

/**
 * The launcher stands in for the dock that is away: the right one, or below the breakpoint the
 * merged one. A dock that is kept back has its own button to bring it back.
 */
export function shouldShowLauncher({
  rightDockVisible,
  bottomDockVisible,
  rightDockKeptBack,
  narrow,
  hidden,
}: LauncherVisibility): boolean {
  if (hidden || rightDockKeptBack) return false;
  return narrow ? !rightDockVisible && !bottomDockVisible : !rightDockVisible;
}

function clampRatio(ratio: number): number {
  return Math.min(1, Math.max(0, ratio));
}

/** A stored ratio clamped into [0, 1]; null for anything else, and the caller takes the default. */
export function parseLauncherRatio(raw: string | null | undefined): number | null {
  if (raw === null || raw === undefined || raw.trim() === "") return null;
  const value = Number(raw);
  return Number.isFinite(value) ? clampRatio(value) : null;
}

/** The storage the launcher reads and writes — localStorage, or a stub in tests. */
export type LauncherStorage = Pick<Storage, "getItem" | "setItem">;

function defaultStorage(): LauncherStorage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null; // the accessor itself throws where site data is blocked
  }
}

/** The stored resting ratio, or the default when nothing usable is stored. */
export function readLauncherRatio(storage: LauncherStorage | null = defaultStorage()): number {
  try {
    return parseLauncherRatio(storage?.getItem(LAUNCHER_Y_KEY)) ?? DEFAULT_LAUNCHER_RATIO;
  } catch {
    return DEFAULT_LAUNCHER_RATIO;
  }
}

export function writeLauncherRatio(
  ratio: number,
  storage: LauncherStorage | null = defaultStorage(),
): void {
  try {
    storage?.setItem(LAUNCHER_Y_KEY, String(clampRatio(ratio)));
  } catch {
    // Private-mode storage failures only cost persistence.
  }
}

// Whether it was put away: the chat page and the Appearance switch both show it and either can
// write it.

let hiddenVersion = 0;
const hiddenListeners = new Set<() => void>();
/** Read from storage once: the chat page draws the launcher at every streamed word. */
let hiddenCache: boolean | null = null;

export function subscribeLauncherHidden(listener: () => void): () => void {
  hiddenListeners.add(listener);
  return () => void hiddenListeners.delete(listener);
}

export function launcherHiddenVersion(): number {
  return hiddenVersion;
}

function hiddenIn(storage: LauncherStorage | null): boolean {
  try {
    return storage?.getItem(LAUNCHER_HIDDEN_KEY) === LAUNCHER_HIDDEN_ON;
  } catch {
    return false;
  }
}

/**
 * Whether the user put the launcher away. Only the stored "1" hides it. An explicit storage
 * bypasses the cache.
 */
export function readLauncherHidden(storage?: LauncherStorage | null): boolean {
  if (storage !== undefined) return hiddenIn(storage);
  if (hiddenCache === null) hiddenCache = hiddenIn(defaultStorage());
  return hiddenCache;
}

function notifyHidden(): void {
  hiddenVersion += 1;
  for (const listener of hiddenListeners) listener();
}

/**
 * Puts the launcher away or brings it back. Without an explicit storage this is a user's choice:
 * cached and carried to the account.
 */
export function writeLauncherHidden(hidden: boolean, storage?: LauncherStorage | null): void {
  const value = hidden ? LAUNCHER_HIDDEN_ON : LAUNCHER_HIDDEN_OFF;
  try {
    if (storage === undefined) writeCached(LAUNCHER_HIDDEN_KEY, value);
    else storage?.setItem(LAUNCHER_HIDDEN_KEY, value);
  } catch {
    // Private-mode storage failures only cost persistence; this session still updates.
  }
  if (storage === undefined) hiddenCache = hidden;
  notifyHidden();
}

// The account's choice replaced the cached one: the next read takes it from the cache.
subscribeAccountApplied(() => {
  hiddenCache = null;
  notifyHidden();
});
