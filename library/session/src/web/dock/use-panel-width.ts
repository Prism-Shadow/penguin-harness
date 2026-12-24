/**
 * Width shared by everything that docks beside the chat: the Workspace files panel, the
 * Agents panel, the Memory panel, and a left or right terminal pane — plus the drag-to-resize
 * machinery the three panels mount.
 *
 * All of them are MUTUALLY EXCLUSIVE — opening one displaces the others — so to the user they
 * read as a single side panel that swaps its content. Independent widths made that swap
 * jump, which is why the width is one value here rather than a per-surface preference: a
 * width dragged on any of them is the width the next one opens at, immediately and after a
 * reload. The terminal pane brings its own resize gesture (it can dock on either side) and
 * writes through setPanelWidth.
 *
 * "Immediately" is what rules out a `useState` per panel over one storage key: only the panel
 * that was mounted and dragged would update, and the others would keep a stale copy until their
 * next remount. So the value lives in a module-level store every hook subscribes to, and the
 * persisted preference is written once per drag (mouseup), not per frame.
 *
 * Width is a layout preference, not session data: it is never reset on a Session switch.
 */
import { useStore } from "zustand/react";
import { createStore } from "zustand/vanilla";

import { rootFontPx } from "./root-font";
import { docksOnScreen, fullscreenDock, isDockVisible, isNarrow, MERGED_BELOW } from "./dock-state";

/**
 * The least width of a right dock, in rem: its tabs, its buttons and what it shows are sized with
 * the text, and narrower it is of no use. Where it does not fit beside the chat the sidebar goes,
 * or the dock is kept back (dock-state.ts); it is never drawn narrower.
 */
export const MIN_WIDTH_REM = 20;
export const panelMinWidth = (): number => MIN_WIDTH_REM * rootFontPx();
/**
 * The chat's reading width beside a right dock (px): its title keeps its stats, a context
 * alert keeps its actions on one row. A dock never opens or drags wider than that leaves.
 */
export const MIN_CONVERSATION_WIDTH = 480;
const WIDTH_STORAGE_KEY = "penguin.panelWidth";

/** Width cap: at most half the window (keeping the chat column usable), plus a hard 720px readability ceiling. */
export function maxWidthFor(windowWidth: number): number {
  return Math.max(panelMinWidth(), Math.min(720, Math.round(windowWidth * 0.5)));
}

/**
 * The room the right dock's resize handle takes from the conversation (px): kept as a margin in
 * the width sums, so the conversation never measures right up to the handle's grab zone.
 */
export const RESIZE_HANDLE_PX = 6;

/** What the window has to gain past the width at which the sidebar left, before it comes back (px). */
const RETURN_MARGIN = 48;

/** The chosen width, less what the chat needs of a row this wide, and never under the dock's least. */
export function dockWidthFor(preferred: number, hostWidth: number): number {
  const beside = hostWidth - MIN_CONVERSATION_WIDTH - RESIZE_HANDLE_PX;
  return Math.max(panelMinWidth(), Math.min(preferred, beside));
}

/**
 * The same rule as {@link dockWidthFor}, as the CSS of the dock's box in the row it stands in. The
 * percentage makes it follow the row in the row's own layout, so a window or a sidebar that changes
 * its width neither starts the dock's motion nor waits for a measurement.
 */
export function dockWidthCss(preferred: number): string {
  return `max(${MIN_WIDTH_REM}rem, min(${preferred}px, 100% - ${MIN_CONVERSATION_WIDTH + RESIZE_HANDLE_PX}px))`;
}

/**
 * Whether the right dock, open on a wide layout, would leave the chat under its reading width
 * in a host this wide (the window less the expanded navigation column): the dock's own minimum
 * and the chat's do not both fit. The app shell answers by hiding its sidebar
 * while this holds, and bringing it back when the dock closes.
 *
 * `crowded`: it did so until now. That holds on until the window has gained a margin, and while
 * it is so narrow that both docks are one surface. There would be room for the sidebar then, but
 * a window dragged across both widths would take it away and bring it back each way.
 */
export function rightDockCrowdsChat(hostWidth: number, crowded = false): boolean {
  if (!docksOnScreen() || !isDockVisible("right")) return false;
  // In a `resize` the media query behind `isNarrow` has not told of its change yet: a window that
  // jumps past the widths with no room for both would hide the sidebar on the way.
  if (isNarrow() || window.innerWidth < MERGED_BELOW) return crowded;
  if (fullscreenDock() === "right") return false;
  const room = hostWidth - MIN_CONVERSATION_WIDTH - RESIZE_HANDLE_PX;
  return room < panelMinWidth() + (crowded ? RETURN_MARGIN : 0);
}

/**
 * Computes the first-frame content width (px) of a docked panel body using the exact same
 * `dockWidthFor(panelWidth(), hostWidth)` logic that `DockPanel` and `DockPanelArea` apply.
 *
 * Covers right dock, bottom dock (full host width or beside an open right dock), fullscreen
 * dock, and the live shared panel-width store (`panelWidth()`). Returns 0 when the host area
 * has not yet been measured or when opening a right dock will hide the sidebar
 * (`rightDockCrowdsChat`), letting `ResizeObserver` + `flushSync` measure post-layout.
 */
export function dockBodyWidthFor(input: {
  position: "right" | "bottom";
  merged: boolean;
  fullscreen: boolean;
  hostWidth: number | null;
  preferredWidth?: number;
  rightDockVisible?: boolean;
  crowdsChat?: boolean;
}): number {
  const { position, merged, fullscreen, hostWidth } = input;
  if (hostWidth === null || hostWidth <= 0) return 0;
  const preferred = input.preferredWidth ?? panelWidth();
  const rightWidth = dockWidthFor(preferred, hostWidth);
  if (position === "right") {
    if (fullscreen) return hostWidth;
    const crowds = input.crowdsChat ?? rightDockCrowdsChat(hostWidth);
    if (crowds) return 0;
    return rightWidth;
  }
  // Bottom dock (including narrow merged dock) fills `[data-dock-bottom-area]`, which spans the
  // full host unless an unmerged right dock sits beside it.
  const rightVisible = input.rightDockVisible ?? isDockVisible("right");
  if (!merged && rightVisible) {
    return Math.max(0, hostWidth - rightWidth);
  }
  return hostWidth;
}

/**
 * Default width ≈ 40% of the window, clamped within the min/max bounds. Deliberately wider than
 * the old ~1/3: one panel now serves both the file tree and the subagent transcript, and the
 * transcript is the demanding tenant — a third of the window renders it as a narrow column of
 * wrapped tool output.
 */
export function defaultWidthFor(windowWidth: number): number {
  return Math.min(
    maxWidthFor(windowWidth),
    Math.max(panelMinWidth(), Math.round(windowWidth * 0.4)),
  );
}

/** Reads the stored preference; null when nothing is stored (or storage is unreadable). */
function storedWidth(): number | null {
  try {
    const own = Number(localStorage.getItem(WIDTH_STORAGE_KEY));
    return Number.isFinite(own) && own > 0 ? own : null;
  } catch {
    return null; // quota / private mode: fall back to the proportional default
  }
}

/**
 * Initial width: the stored preference (within this window's cap, so an oversized value carried over
 * from another device can't crowd out the chat column) over the proportional default. A width under
 * the least stays the chosen one: the dock is drawn at the least while the text is this large.
 */
function initialWidth(): number {
  const stored = storedWidth();
  if (stored === null) return defaultWidthFor(window.innerWidth);
  return Math.min(maxWidthFor(window.innerWidth), Math.round(stored));
}

// —— Module-level store: one width, every subscriber re-renders on change ——

// null = not initialized yet: the width stays lazy (computed on the first read, i.e. the
// first mounted panel's render), exactly like the pre-zustand module variable — an eager
// initialWidth() at module load would run the legacy-key migration on every page load.
const widthStore = createStore<{ width: number | null }>(() => ({ width: null }));

function readWidth(): number {
  const { width } = widthStore.getState();
  if (width !== null) return width;
  // First read happens during the first subscriber's render, before anything subscribed:
  // seeding via setState here notifies nobody, so it is safe inside a render.
  const initial = initialWidth();
  widthStore.setState({ width: initial });
  return initial;
}

function writeWidth(next: number): void {
  if (next === widthStore.getState().width) return;
  widthStore.setState({ width: next });
}

/** The current shared width, read outside React (measuring a drop region mid-drag). */
export function panelWidth(): number {
  return readWidth();
}

/** Subscribes to the shared width alone — for a consumer with its own resize gesture. */
export function usePanelWidthValue(): number {
  return useStore(widthStore, () => readWidth());
}

/** Sets the shared width from another surface's drag, clamped to the same bounds. */
export function setPanelWidth(px: number): void {
  writeWidth(Math.min(maxWidthFor(window.innerWidth), Math.max(panelMinWidth(), Math.round(px))));
}

/** Persists the current width; call once at the end of a drag, not per frame. */
export function persistPanelWidth(): void {
  try {
    localStorage.setItem(WIDTH_STORAGE_KEY, String(Math.round(readWidth())));
  } catch {
    /* best-effort persistence (quota / private mode) */
  }
}

/** Back to the window-proportional default, clearing the stored preference. */
export function resetPanelWidth(): void {
  writeWidth(defaultWidthFor(window.innerWidth));
  try {
    localStorage.removeItem(WIDTH_STORAGE_KEY);
  } catch {
    /* best-effort */
  }
}
