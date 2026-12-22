/**
 * The page's bottom-right corner, for one small panel that floats over the page (a plugin's, through
 * `usePageCorner` of the plugin face): where it may stand so that it covers nothing the reader is
 * working with.
 *
 * - The page is the area a page registers ({@link usePageCornerArea}: the conversation, without
 *   its toolbar and its docks), else the main column.
 * - The panel stands clear of the chat composer with its notices and approvals, and of the app's
 *   own corner column, the progress cards and the downloads (corner-clearance.ts).
 * - It takes the lowest free space that holds it whole. When none does, it is given the tallest one,
 *   and told that it does not fit: it can fold itself, or scroll inside that height.
 * - There is no corner while an app's window is in front, a dock is full screen, or company mode is
 *   shown, whose pages register no composer.
 */
import { useEffect, useState } from "react";
import type { RefObject } from "react";
import { useLocation } from "react-router";
import type { PageCorner } from "@prismshadow/penguin-web-plugin";
import { windowInFront } from "./app-window-address";
import { cornerSurfaces, onCornerSurfacesMoved } from "./corner-clearance";

/** The panel's distance from the page's edges (1rem), and the space kept from what it stands above. */
const EDGE_REM = 1;
const GAP_PX = 8;

export interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Where a panel of `size` stands in `area` clear of `obstacles`, all in window coordinates. */
export function placeInPageCorner(
  area: Box,
  obstacles: readonly Box[],
  size: { width: number; height: number },
  view: { width: number; height: number; edge: number },
): PageCorner {
  const right = area.right - view.edge;
  const left = Math.max(area.left + view.edge, right - size.width);
  const top = area.top + view.edge;
  // Walks up from the corner: each obstacle in the way ends one free space and starts the next.
  const inTheWay = obstacles
    .filter((o) => o.right > left - GAP_PX && o.left < right + GAP_PX && o.bottom > o.top)
    .sort((a, b) => b.bottom - a.bottom);
  const spaces: Array<{ floor: number; height: number }> = [];
  let floor = area.bottom - view.edge;
  for (const o of inTheWay) {
    if (o.top >= floor + GAP_PX) continue;
    spaces.push({ floor, height: floor - Math.max(top, o.bottom + GAP_PX) });
    floor = Math.min(floor, o.top - GAP_PX);
  }
  spaces.push({ floor, height: floor - top });
  const whole = spaces.find((space) => space.height >= size.height);
  const best = whole ?? spaces.reduce((a, b) => (b.height > a.height ? b : a));
  return {
    right: view.width - right,
    bottom: view.height - best.floor,
    maxWidth: Math.max(0, right - area.left - view.edge),
    maxHeight: Math.max(0, best.height),
    fits: whole !== undefined,
  };
}

const areas = new Set<HTMLElement>();
const areaListeners = new Set<() => void>();
const areasChanged = () => areaListeners.forEach((listener) => listener());

/** Names `element` the page's area, whose corner a floating panel takes, for as long as it is mounted. */
export function usePageCornerArea(element: HTMLElement | null): void {
  useEffect(() => {
    if (element === null) return;
    areas.add(element);
    areasChanged();
    return () => {
      areas.delete(element);
      areasChanged();
    };
  }, [element]);
}

/** On screen: laid out, and in no page that is kept mounted behind another. */
function onScreen(element: HTMLElement): boolean {
  const box = element.getBoundingClientRect();
  if (box.width === 0 || box.height === 0) return false;
  return element.checkVisibility?.({ visibilityProperty: true }) ?? true;
}

const viewport = () => document.querySelector<HTMLElement>("[data-page-viewport]");

/** The panel's height with nothing scrolled away inside it (`CornerWindow`'s body). */
function wholeHeight(panel: HTMLElement): number {
  const body = panel.querySelector<HTMLElement>("[data-corner-scroll]");
  return panel.offsetHeight + (body === null ? 0 : body.scrollHeight - body.clientHeight);
}

function measure(panel: HTMLElement | null): PageCorner | null {
  const main = viewport();
  if (main === null || main.querySelector("[data-fullscreen]") !== null) return null;
  const area = [...areas].filter(onScreen).at(-1) ?? main;
  const obstacles = [
    ...cornerSurfaces().filter(onScreen),
    ...document.querySelectorAll<HTMLElement>("[data-corner-column]"),
  ].map((element) => element.getBoundingClientRect());
  const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  return placeInPageCorner(
    area.getBoundingClientRect(),
    obstacles,
    { width: panel?.offsetWidth ?? 0, height: panel === null ? 0 : wholeHeight(panel) },
    { width: window.innerWidth, height: window.innerHeight, edge: EDGE_REM * rem },
  );
}

const same = (a: PageCorner | null, b: PageCorner | null): boolean =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.right === b.right &&
    a.bottom === b.bottom &&
    a.maxWidth === b.maxWidth &&
    a.maxHeight === b.maxHeight &&
    a.fits === b.fits);

/** Where the panel in `ref` stands in the page's corner, followed as the page changes; null while there is no corner to stand in. */
export function usePageCorner(ref: RefObject<HTMLElement | null>): PageCorner | null {
  const location = useLocation();
  const away = windowInFront(location) !== null || /^\/org(\/|$)/.test(location.pathname);
  const [corner, setCorner] = useState<PageCorner | null>(null);
  useEffect(() => {
    if (away) {
      setCorner(null);
      return;
    }
    let frame = 0;
    const update = () => {
      const next = measure(ref.current);
      setCorner((current) => (same(current, next) ? current : next));
    };
    // The boxes that move the corner: the page's areas, the app's corner column, the panel itself.
    const resized = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    const watch = () => {
      resized?.disconnect();
      const main = viewport();
      for (const box of [main, ...areas, ref.current]) if (box !== null) resized?.observe(box);
      const column = document.querySelector("[data-corner-column]");
      if (column !== null) resized?.observe(column);
      update();
    };
    watch();
    // The page of a new address is laid out after this effect.
    frame = requestAnimationFrame(watch);
    areaListeners.add(watch);
    const stop = onCornerSurfacesMoved(update);
    window.addEventListener("resize", update);
    const main = viewport();
    const fullScreen =
      typeof MutationObserver === "undefined" ? null : new MutationObserver(update);
    if (main !== null) {
      fullScreen?.observe(main, {
        subtree: true,
        attributes: true,
        attributeFilter: ["data-fullscreen"],
      });
    }
    return () => {
      cancelAnimationFrame(frame);
      areaListeners.delete(watch);
      stop();
      window.removeEventListener("resize", update);
      resized?.disconnect();
      fullScreen?.disconnect();
    };
  }, [ref, away, location]);
  return corner;
}
