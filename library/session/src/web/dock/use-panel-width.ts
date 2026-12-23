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
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type RefObject,
} from "react";

import { useStore } from "zustand/react";
import { createStore } from "zustand/vanilla";

import { docksOnScreen, fullscreenDock, isDockVisible, isNarrow } from "./dock-state";

const MIN_WIDTH = 320;
/**
 * The chat's reading width beside a right dock (px): its title keeps its stats, a context
 * alert keeps its actions on one row. A dock never opens or drags narrower than that leaves.
 */
export const MIN_CONVERSATION_WIDTH = 480;
const WIDTH_STORAGE_KEY = "penguin.panelWidth";

/** Width cap: at most half the window (keeping the chat column usable), plus a hard 720px readability ceiling. */
export function maxWidthFor(windowWidth: number): number {
  return Math.max(MIN_WIDTH, Math.min(720, Math.round(windowWidth * 0.5)));
}

/**
 * The room the right dock's resize handle takes from the conversation (px): kept as a margin in
 * the width sums, so the conversation never measures right up to the handle's grab zone.
 */
export const RESIZE_HANDLE_PX = 6;

/** What the window has to gain past the width at which the sidebar left, before it comes back (px). */
const RETURN_MARGIN = 48;

/** Keep the conversation usable when the navigation column takes a larger share of the window. */
export function dockWidthFor(preferred: number, hostWidth: number): number {
  return Math.max(0, Math.min(preferred, hostWidth - MIN_CONVERSATION_WIDTH - RESIZE_HANDLE_PX));
}

/**
 * The same rule as {@link dockWidthFor}, as the CSS of the dock's box in the row it stands in. The
 * percentage makes it follow the row in the row's own layout, so a window or a sidebar that changes
 * its width neither starts the dock's motion nor waits for a measurement.
 */
export function dockWidthCss(preferred: number): string {
  return `min(${preferred}px, max(0px, 100% - ${MIN_CONVERSATION_WIDTH + RESIZE_HANDLE_PX}px))`;
}

/**
 * Whether the right dock, open on a wide layout, would leave the chat under its reading width
 * in a host this wide (the window less the expanded navigation column): the dock's own minimum
 * and the chat's do not both fit. The app shell answers by stepping its sidebar to the rail
 * while this holds, and bringing it back when the dock closes.
 *
 * `crowded`: it did so until now. That holds on until the window has gained a margin, and while
 * it is so narrow that both docks are one surface. There would be room for the sidebar then, but
 * a window dragged across both widths would take it away and bring it back each way.
 */
export function rightDockCrowdsChat(hostWidth: number, crowded = false): boolean {
  if (!docksOnScreen() || !isDockVisible("right")) return false;
  if (isNarrow()) return crowded;
  if (fullscreenDock() === "right") return false;
  const room = hostWidth - MIN_CONVERSATION_WIDTH - RESIZE_HANDLE_PX;
  return room < MIN_WIDTH + (crowded ? RETURN_MARGIN : 0);
}

/**
 * Computes the first-frame content width (px) of a docked panel body using the exact same
 * `dockWidthFor(panelWidth(), hostWidth)` logic that `DockPanel` and `DockPanelArea` apply.
 *
 * Covers right dock, bottom dock (full host width or beside an open right dock), fullscreen
 * dock, and the live shared panel-width store (`panelWidth()`). Returns 0 when the host area
 * has not yet been measured or when opening a right dock will step the sidebar down to its
 * rail (`rightDockCrowdsChat`), letting `ResizeObserver` + `flushSync` measure post-layout.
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
  return Math.min(maxWidthFor(windowWidth), Math.max(MIN_WIDTH, Math.round(windowWidth * 0.4)));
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

/** Initial width: the stored preference (clamped back within this window's bounds, so an oversized value carried over from another device can't crowd out the chat column) over the proportional default. */
function initialWidth(): number {
  const stored = storedWidth();
  if (stored === null) return defaultWidthFor(window.innerWidth);
  return Math.min(maxWidthFor(window.innerWidth), Math.max(MIN_WIDTH, Math.round(stored)));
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

export interface PanelWidthState {
  width: number;
  resizing: boolean;
  startResize: (e: ReactMouseEvent<HTMLDivElement>) => void;
  /** Double-clicking the drag handle: width reverts to the window-proportional default, and the stored preference is cleared. */
  resetWidth: () => void;
  /** Ref to the docked panel's root node: drag-to-resize uses its right edge to compute the target width. */
  panelRef: RefObject<HTMLDivElement | null>;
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
  writeWidth(Math.min(maxWidthFor(window.innerWidth), Math.max(MIN_WIDTH, Math.round(px))));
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

/**
 * The shared width plus this panel's own drag state. `resizing` and `panelRef` stay per-panel
 * (each panel has its own DOM node and its own handle); only the width crosses between them.
 */
export function usePanelWidth(): PanelWidthState {
  const width = useStore(widthStore, () => readWidth());
  const [resizing, setResizing] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  // Drag-to-resize: during mousemove, computes the width from the panel's right edge and clamps
  // it within the min/max bounds; locks the cursor/selection during the drag to avoid
  // accidentally selecting page text on a fast drag.
  useEffect(() => {
    if (!resizing) return;
    const onMove = (e: MouseEvent) => {
      const rect = panelRef.current?.getBoundingClientRect();
      const right = rect ? rect.right : window.innerWidth;
      writeWidth(Math.min(maxWidthFor(window.innerWidth), Math.max(MIN_WIDTH, right - e.clientX)));
    };
    // Only persist once the drag ends: mousemove fires every frame, and it's not worth writing to localStorage on every frame.
    const onUp = () => {
      setResizing(false);
      persistPanelWidth();
    };
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [resizing]);

  const startResize = useCallback((e: ReactMouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    setResizing(true);
  }, []);

  // Clears rather than writing the default value: this way the default keeps following the
  // window's proportion going forward, instead of being frozen at the current pixel value.
  const resetWidth = useCallback(resetPanelWidth, []);

  // When the window shrinks, clamp the width back within the cap so the docked panel can't
  // crowd out the chat column. Shrinks only, never grows back, and never overwrites the stored
  // preference: enlarging the window again relies on a refresh or a double-click on the handle.
  // All three panels register this; the clamp is idempotent, so the duplicates are harmless.
  useEffect(() => {
    const onResize = () => writeWidth(Math.min(readWidth(), maxWidthFor(window.innerWidth)));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  return { width, resizing, startResize, resetWidth, panelRef };
}
