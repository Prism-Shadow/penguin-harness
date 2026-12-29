/**
 * The decisions behind the chat page's floating dock launcher (dock-launcher.tsx), free of the DOM:
 * whether it shows at all, and how far down the chat body the ball rests.
 *
 * Where it rests is this screen's layout and stays in this browser; whether it shows at all is a
 * Settings preference, so it follows the account (lib/account-sync).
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
 * The launcher stands in for whichever dock surface is away, so it shows exactly while
 * that surface's room is free. Wide: the right dock is the one it opens into, so only that
 * dock's state counts. Narrow: the two docks render as ONE merged bottom surface, and the
 * launcher would sit on top of it, so it shows only while neither dock is open. Either way
 * the put-it-away preference wins over the layout. A dock that is kept back has its own button to
 * bring it back, and the launcher beside that would be a second one.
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

/**
 * A stored ratio, made safe to use: a finite number is clamped into [0, 1]; anything else
 * (absent, malformed, hand-edited) is null, and the caller falls back to the default.
 */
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

// ------------------------------------------------------------- put away, and brought back
//
// A tiny store rather than a plain read, because two places far apart render from it: the
// launcher's own mount on the chat page, and the Appearance switch that turns it back on.
// Either can write it, and both have to follow the other. The version counter is the
// useSyncExternalStore snapshot; callers then read the value with readLauncherHidden().

let hiddenVersion = 0;
const hiddenListeners = new Set<() => void>();
/**
 * The live value, read from storage once and kept in memory afterwards: the launcher is
 * rendered from the chat page, which re-renders on every streamed token, and that is no
 * place for a synchronous storage read. Like the dock layout store, this means a change
 * made in another tab is not seen until a reload.
 */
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
 * Whether the user put the launcher away. Only the stored "1" hides it; anything else —
 * absent, stale, hand-edited — shows it. An explicit storage bypasses the cache.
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
 * Puts the launcher away or brings it back, and tells everything rendering from it. Without an
 * explicit storage this is a user's choice: cached and carried to the account.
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
