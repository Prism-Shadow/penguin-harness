/**
 * The page's bottom-right corner, for one small panel that floats over the page (a plugin's, through
 * `usePageCorner` of the plugin face): where it may stand so that it covers nothing the reader is
 * working with.
 *
 * - The page is the area a page registers ({@link usePageCornerArea}: the conversation, without
 *   its toolbar and its docks), else the main column.
 * - Never covered: the chat composer with its notices, the app's own corner column with the
 *   progress cards and the downloads (corner-clearance.ts), and whatever is marked
 *   `data-corner-keep="always"` (a call waiting for approval).
 * - Covered only when the reader asks for the panel: what is marked `data-corner-keep="content"`,
 *   the page's own content (the messages, the start page's title, the dock launcher), what stands
 *   in a row marked `data-corner-keep="parts"` but not the row's empty sides, and the whole of a
 *   page that registers no area (the plugins, the App Center).
 * - It takes the lowest free space that holds it, whole or with its body scrolling
 *   (`minHeight`). When none does without covering content, it is told that it does not fit, and
 *   given a place that covers content only: it can fold itself, or stand there if asked for.
 * - Content it stands over sideways is marked `data-corner-over` and told the panel's height
 *   (`--corner-room`), so a page can leave that room at its end and the last line is never stuck
 *   behind the panel. Sideways only: the room itself moves the
 *   content up and down, and must not undo the mark.
 * - There is no corner while an app's window is in front, a dock is full screen, something of the
 *   page's own is open over it (`data-corner-keep="clear"`: the launcher's shortcuts), or company
 *   mode is shown, whose pages register no composer.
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

/** What a corner's panel stands clear of: `always`, and `content` unless the reader asks for it. */
export interface CornerObstacles {
  always: readonly Box[];
  content: readonly Box[];
}

export interface PanelSize {
  width: number;
  height: number;
  /** The least height it works in, its body scrolling; its whole height when omitted. */
  minHeight?: number;
}

interface View {
  width: number;
  height: number;
  edge: number;
}

/** Whether a box standing between `left` and `right` has `content` above, below or behind it. */
const sharesColumn = (content: Box, left: number, right: number): boolean =>
  content.right > left - GAP_PX && content.left < right + GAP_PX;

/** Where a panel of `size` stands in `area` clear of `obstacles`, all in window coordinates. */
export function placeInPageCorner(
  area: Box,
  obstacles: CornerObstacles,
  size: PanelSize,
  view: View,
): PageCorner {
  const clear = standClearOf(area, [...obstacles.always, ...obstacles.content], size, view);
  if (clear.fits) return clear;
  return { ...standClearOf(area, obstacles.always, size, view), fits: false };
}

function standClearOf(
  area: Box,
  obstacles: readonly Box[],
  size: PanelSize,
  view: View,
): PageCorner {
  const right = area.right - view.edge;
  const left = Math.max(area.left + view.edge, right - size.width);
  const top = area.top + view.edge;
  // Walks up from the corner: each obstacle in the way ends one free space and starts the next.
  const inTheWay = obstacles
    .filter((o) => sharesColumn(o, left, right) && o.bottom > o.top)
    .sort((a, b) => b.bottom - a.bottom);
  const spaces: Array<{ floor: number; height: number }> = [];
  let floor = area.bottom - view.edge;
  for (const o of inTheWay) {
    if (o.top >= floor + GAP_PX) continue;
    spaces.push({ floor, height: floor - Math.max(top, o.bottom + GAP_PX) });
    floor = Math.min(floor, o.top - GAP_PX);
  }
  spaces.push({ floor, height: floor - top });
  const least = Math.min(size.height, size.minHeight ?? size.height);
  const enough = spaces.find((space) => space.height >= least);
  const best = enough ?? spaces.reduce((a, b) => (b.height > a.height ? b : a));
  return {
    right: view.width - right,
    bottom: view.height - best.floor,
    maxWidth: Math.max(0, right - area.left - view.edge),
    maxHeight: Math.max(0, best.height),
    fits: enough !== undefined,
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

const kept = (main: HTMLElement, how: "always" | "content" | "parts" | "clear"): HTMLElement[] =>
  [...main.querySelectorAll<HTMLElement>(`[data-corner-keep="${how}"]`)].filter(onScreen);
/** The page's content: the marked elements, and what stands in the marked rows. */
const contentOf = (main: HTMLElement): HTMLElement[] => [
  ...kept(main, "content"),
  ...kept(main, "parts").flatMap((row) =>
    [...row.children].filter((e) => e instanceof HTMLElement),
  ),
];
const boxesOf = (elements: readonly HTMLElement[]) =>
  elements.map((element) => element.getBoundingClientRect());

function measure(panel: HTMLElement | null, minHeightRem: number | undefined): PageCorner | null {
  const main = viewport();
  if (main === null || main.querySelector("[data-fullscreen]") !== null) return null;
  if (kept(main, "clear").length > 0) return null;
  const named = [...areas].filter(onScreen).at(-1);
  const area = named ?? main;
  const obstacles = {
    always: boxesOf([
      ...cornerSurfaces().filter(onScreen),
      ...document.querySelectorAll<HTMLElement>("[data-corner-column]"),
      ...kept(main, "always"),
    ]),
    // A page that names no area is content all over: a list, a form.
    content: boxesOf(named === undefined ? [main] : contentOf(main)),
  };
  const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  return placeInPageCorner(
    area.getBoundingClientRect(),
    obstacles,
    {
      width: panel?.offsetWidth ?? 0,
      height: panel === null ? 0 : wholeHeight(panel),
      ...(minHeightRem !== undefined ? { minHeight: minHeightRem * rem } : {}),
    },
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

/** The room each panel asks for at the end of the content it stands over. */
const rooms = new Map<object, { over: readonly HTMLElement[]; height: number }>();
let told: readonly HTMLElement[] = [];
let telling = 0;

/**
 * Told once a frame: where one panel gives way to another (the pill to the open guide), the room
 * passes over in one step. Taken away in between, the content would be shorter for a moment and
 * pull a view that stands at its end off it.
 */
function askRoom(claim: object, over: readonly HTMLElement[], height: number): void {
  if (over.length > 0) rooms.set(claim, { over, height });
  else if (!rooms.delete(claim)) return;
  telling ||= requestAnimationFrame(() => {
    telling = 0;
    const now = new Map<HTMLElement, number>();
    for (const asked of rooms.values()) {
      for (const el of asked.over) now.set(el, Math.max(now.get(el) ?? 0, asked.height));
    }
    for (const el of told) {
      if (now.has(el)) continue;
      delete el.dataset.cornerOver;
      el.style.removeProperty("--corner-room");
    }
    for (const [el, room] of now) {
      el.dataset.cornerOver = "";
      el.style.setProperty("--corner-room", `${room}px`);
    }
    told = [...now.keys()];
  });
}

/** How long the page may change before the corner is measured again, ms: a reply changes it many times a second. */
const SETTLE_MS = 150;

/**
 * Where the panel in `ref` stands in the page's corner, followed as the page changes; null while
 * there is no corner to stand in. `minHeight` is in rem, as the panel's own sizes are.
 */
export function usePageCorner(
  ref: RefObject<HTMLElement | null>,
  { minHeight }: { minHeight?: number } = {},
): PageCorner | null {
  const location = useLocation();
  const away = windowInFront(location) !== null || /^\/org(\/|$)/.test(location.pathname);
  const [corner, setCorner] = useState<PageCorner | null>(null);
  useEffect(() => {
    if (away) {
      setCorner(null);
      return;
    }
    let frame = 0;
    const claim = {};
    const markOver = (next: PageCorner | null) => {
      const panel = ref.current;
      const main = viewport();
      const right = window.innerWidth - (next?.right ?? 0);
      // A hidden panel (inert) only asks for its place.
      const over =
        next === null || panel === null || panel.inert || main === null
          ? []
          : kept(main, "content").filter((element) =>
              sharesColumn(element.getBoundingClientRect(), right - panel.offsetWidth, right),
            );
      askRoom(claim, over, panel?.offsetHeight ?? 0);
    };
    const update = () => {
      const next = measure(ref.current, minHeight);
      markOver(next);
      setCorner((current) => (same(current, next) ? current : next));
    };
    // The boxes that move the corner: the page's areas, the app's corner column, the panel itself.
    const resized = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    const watch = () => {
      resized?.disconnect();
      const main = viewport();
      const boxes = [main, ...areas, ref.current, document.querySelector("[data-corner-column]")];
      if (main !== null) boxes.push(...kept(main, "always"), ...contentOf(main));
      for (const box of boxes) if (box !== null) resized?.observe(box);
      update();
    };
    watch();
    // The page of a new address is laid out after this effect.
    frame = requestAnimationFrame(watch);
    areaListeners.add(watch);
    const stop = onCornerSurfacesMoved(update);
    window.addEventListener("resize", update);
    let settling: ReturnType<typeof setTimeout> | null = null;
    const settle = () => {
      settling ??= setTimeout(() => {
        settling = null;
        watch();
      }, SETTLE_MS);
    };
    // Scrolling moves what is kept clear, and scroll does not bubble.
    window.addEventListener("scroll", settle, { capture: true, passive: true });
    const main = viewport();
    const changed = typeof MutationObserver === "undefined" ? null : new MutationObserver(settle);
    if (main !== null) {
      changed?.observe(main, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ["data-fullscreen", "data-corner-keep"],
      });
    }
    // Shown or hidden, the panel keeps its size, so only its `inert` tells that it now covers something.
    const shown = typeof MutationObserver === "undefined" ? null : new MutationObserver(update);
    if (ref.current !== null) {
      shown?.observe(ref.current, { attributes: true, attributeFilter: ["inert"] });
    }
    return () => {
      cancelAnimationFrame(frame);
      markOver(null);
      if (settling !== null) clearTimeout(settling);
      areaListeners.delete(watch);
      stop();
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", settle, { capture: true });
      resized?.disconnect();
      changed?.disconnect();
      shown?.disconnect();
    };
  }, [ref, away, location, minHeight]);
  return corner;
}
