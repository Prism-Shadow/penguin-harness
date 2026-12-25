/**
 * Keeps the bottom-right corner column — the download window (web-app/corner-stack.tsx) and the
 * kit's toasts stacked above it — off the surfaces a user types in. A surface that must never
 * be covered registers its root with {@link useKeepCornerClear} (the chat composer does, its
 * notices and send button included); the column follows {@link followCornerPlace}.
 *
 * While a registered surface reaches under the column's width, the column stands above that
 * surface's top edge instead of at the window's bottom, and is capped to the room left above it
 * under the top chrome ({@link TOP_CHROME_REM}): the download window shows fewer rows and scrolls
 * inside rather than running under the composer or over the page's header. Where no surface
 * reaches under it (a wide window whose composer ends left of the corner, a page without
 * one), the column keeps its ordinary place. The column is never folded or moved sideways for
 * this, so the toasts and the download window stay in the one place they always are.
 */
import { useEffect } from "react";
import type { RefObject } from "react";
import { hasNativeResizeObserver } from "./defer-after-paint";

/**
 * The corner column's place when it is lifted: its distance from the window's bottom edge and
 * the most height it may take, both in CSS pixels.
 */
export interface CornerPlace {
  bottom: number;
  maxHeight: number;
}

/** The column's distance from the window's right and bottom edges, as its classes set it (1rem). */
const EDGE_REM = 1;
/** The column's widest card (the download window's `sm:w-80`). */
const COLUMN_REM = 20;
/** Below this width (Tailwind's `sm`) the column spans the window between its edges. */
const SM_PX = 640;
/**
 * The room the lifted column leaves at the top of the window, under the desktop title band: the
 * notice banner, the page header and the dock panes' toolbars (about 6.25rem together), plus a gap.
 */
const TOP_CHROME_REM = 7;
/** The space kept between the column and the surface under it. */
const GAP_PX = 8;

interface Box {
  left: number;
  right: number;
  top: number;
  width: number;
  height: number;
}

/**
 * The column's place clear of `surfaces`, or null when none reaches under it. `top` is the room
 * the column must leave at the top of the window (the desktop title band and the top chrome).
 */
export function cornerPlaceClearOf(
  surfaces: readonly Box[],
  view: { width: number; height: number; rem: number; top: number },
): CornerPlace | null {
  const edge = EDGE_REM * view.rem;
  const width = view.width < SM_PX ? view.width - 2 * edge : COLUMN_REM * view.rem;
  const left = view.width - edge - width;
  const right = view.width - edge;
  let bottom = edge;
  for (const box of surfaces) {
    if (box.width === 0 || box.height === 0) continue;
    if (box.right <= left || box.left >= right) continue;
    bottom = Math.max(bottom, view.height - box.top + GAP_PX);
  }
  if (bottom === edge) return null;
  return { bottom, maxHeight: Math.max(0, view.height - bottom - view.top) };
}

const surfaces = new Set<HTMLElement>();
const listeners = new Set<() => void>();
let notifyFrame = 0;
const flushNotify = () => {
  notifyFrame = 0;
  listeners.forEach((listener) => listener());
};
const notify = () => {
  if (!hasNativeResizeObserver() || typeof requestAnimationFrame !== "function") {
    flushNotify();
    return;
  }
  if (notifyFrame === 0) notifyFrame = requestAnimationFrame(flushNotify);
};

/** Asks for the place again: something that is not registered came or went (a dialog). */
export const lookAgain = notify;

/** The row of buttons that ends a dialog or a sheet: what its toast is most likely about. */
const DIALOG_BUTTONS =
  '[role="dialog"] :is([data-slot="dialog-footer"], [data-slot="sheet-footer"], [data-slot="paged-dialog-actions"])';

/** Keeps the corner column off `ref`'s element for as long as the caller is mounted. */
export function useKeepCornerClear(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const element = ref.current;
    if (element === null) return;
    surfaces.add(element);
    // Its size moves its top (a composer grows as it is typed in, a notice comes and goes) and
    // its width moves its right edge (a dock opening beside it). It also moves without changing
    // size — a bottom dock opening under the conversation pushes the composer up — and then a
    // box around it changes size, so its ancestors are watched too.
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(notify);
    for (let box: HTMLElement | null = element; box !== null; box = box.parentElement) {
      observer?.observe(box);
    }
    notify();
    return () => {
      observer?.disconnect();
      surfaces.delete(element);
      notify();
    };
  }, [ref]);
}

function measure(): CornerPlace | null {
  const buttons = document.querySelectorAll(DIALOG_BUTTONS);
  if (surfaces.size === 0 && buttons.length === 0) return null;
  const root = document.documentElement;
  const style = getComputedStyle(root);
  const rem = Number.parseFloat(style.fontSize) || 16;
  const band = Number.parseFloat(style.getPropertyValue("--window-band-height")) || 0;
  // A page that was left keeps its composer for a moment. It is out of sight, and asking where it
  // is would lay the whole page out again.
  const seen = [...surfaces].filter((element) => !element.closest("[data-workspace-page][inert]"));
  return cornerPlaceClearOf(
    [...seen, ...buttons].map((element) => element.getBoundingClientRect()),
    { width: window.innerWidth, height: window.innerHeight, rem, top: band + TOP_CHROME_REM * rem },
  );
}

const samePlace = (a: CornerPlace | null, b: CornerPlace | null): boolean =>
  a === b || (a !== null && b !== null && a.bottom === b.bottom && a.maxHeight === b.maxHeight);

/**
 * Tells `listener` the corner column's place clear of every registered surface, now and at each
 * change; null for its ordinary place. While the composer or a panel beside it changes its size
 * that is once a frame, so a listener writes it where it belongs and renders nothing.
 */
export function followCornerPlace(listener: (place: CornerPlace | null) => void): () => void {
  let place = measure();
  const update = () => {
    const next = measure();
    if (samePlace(place, next)) return;
    place = next;
    listener(next);
  };
  listeners.add(update);
  window.addEventListener("resize", update);
  listener(place);
  return () => {
    listeners.delete(update);
    window.removeEventListener("resize", update);
  };
}
