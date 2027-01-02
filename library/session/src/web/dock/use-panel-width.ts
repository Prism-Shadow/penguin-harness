/**
 * The right dock shares a preferred width across tabs and Sessions. The measured row bounds
 * the width on screen. A smaller window or a wider navigation column can temporarily reduce it
 * without changing the preference.
 */
import { RESIZE_HANDLE_PX } from "@prismshadow/penguin-ui";
import { TEXT_SIZE_PX, type TextSize } from "@prismshadow/penguin-ui/boot";
import { useStore } from "zustand/react";
import { createStore } from "zustand/vanilla";

const MIN_WIDTH = 320;
const MAX_DEFAULT_WIDTH = 720;
/** At larger text sizes the composer needs space for its first tool beside the fixed actions. */
export function conversationWidthFor(textSize: TextSize): number {
  return Math.max(320, Math.ceil(18.5 * parseFloat(TEXT_SIZE_PX[textSize])));
}
const WIDTH_STORAGE_KEY = "penguin.panelWidth";

/** Keep the conversation usable when the navigation column takes a larger share of the window. */
export function dockWidthLimit(hostWidth: number, textSize: TextSize): number {
  return Math.max(0, hostWidth - conversationWidthFor(textSize) - RESIZE_HANDLE_PX);
}

/** Only the initial and reset sizes use the proportional default. */
export function defaultWidthFor(windowWidth: number): number {
  return Math.min(MAX_DEFAULT_WIDTH, Math.max(MIN_WIDTH, Math.round(windowWidth * 0.4)));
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

// Read lazily so importing the module does not touch browser globals.
const widthStore = createStore<{ width: number | null }>(() => ({ width: null }));

function readWidth(): number {
  const { width } = widthStore.getState();
  if (width !== null) return width;
  // First read happens during the first subscriber's render, before anything subscribed:
  // seeding via setState here notifies nobody, so it is safe inside a render.
  const stored = storedWidth();
  const initial =
    stored === null ? defaultWidthFor(window.innerWidth) : Math.max(MIN_WIDTH, Math.round(stored));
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

/** The drag already accounts for the space left beside the conversation. */
export function setPanelWidth(px: number, limit: number): void {
  writeWidth(Math.max(MIN_WIDTH, Math.min(limit, Math.round(px))));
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
