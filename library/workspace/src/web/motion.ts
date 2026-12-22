/**
 * Presence for the library pages (DESIGN.md §Motion): what the kit's presence primitives do for
 * its own parts, for nodes whose className React owns, so a re-render mid-motion cannot strip a
 * class.
 *
 * - `useSwapFade`: a box that stays fades its new contents in when `key` changes (a route's page,
 *   a skeleton giving way to its content, a spinner giving way to its mark). What left the box
 *   goes at once under the incoming fade, so nothing is drawn twice.
 * - `usePresence`: a conditionally shown element stays mounted while it fades out, and fades in
 *   when it arrives (an unread count, a floating button).
 *
 * Timing is the kit's spring tokens read from the live theme (`--duration-spring-*`,
 * `--ease-spring-*`): an entrance fades on effects.default, an exit on effects.fast. Under
 * reduced motion both fade on effects.fast (ML7: fades stay, nothing travels). The first render
 * never animates: nothing animates on load.
 */
import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { hasNativeResizeObserver } from "@prismshadow/penguin-web/internal";

type Spring = "effects-fast" | "effects-default" | "spatial-default";
type Box = HTMLElement | SVGElement;

const tokenCache = new Map<string, string>();
let tokenWatching = false;
let reducedQuery: MediaQueryList | null = null;
let reducedMatchMedia: typeof window.matchMedia | null = null;

function watchTokens(): void {
  if (tokenWatching || typeof document === "undefined" || typeof MutationObserver === "undefined") {
    return;
  }
  tokenWatching = true;
  const clear = () => tokenCache.clear();
  new MutationObserver(clear).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme", "data-motion", "class", "style"],
  });
  new MutationObserver((records) => {
    for (const r of records) {
      for (const n of [...r.addedNodes, ...r.removedNodes]) {
        if (
          n instanceof HTMLStyleElement ||
          (n instanceof HTMLLinkElement && n.rel === "stylesheet")
        ) {
          clear();
          return;
        }
      }
    }
  }).observe(document.head, { childList: true });
}

function readToken(name: string): string {
  if (typeof document === "undefined") return "";
  watchTokens();
  const cached = tokenCache.get(name);
  if (cached !== undefined) return cached;
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  if (tokenWatching) tokenCache.set(name, value);
  return value;
}

/** A spring token's duration and easing, read from the live theme (0ms when the theme has none). */
export function timing(spring: Spring): KeyframeAnimationOptions {
  const raw = readToken(`--duration-spring-${spring}`);
  const value = parseFloat(raw);
  const duration = Number.isFinite(value) ? (raw.endsWith("ms") ? value : value * 1000) : 0;
  return {
    duration,
    easing: readToken(`--ease-spring-${spring}`) || "ease-out",
  };
}

export function reducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  if (reducedMatchMedia !== window.matchMedia) {
    reducedMatchMedia = window.matchMedia;
    reducedQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  }
  return reducedQuery?.matches === true;
}

/** A view transition already moves the whole page: a second fade under it would double it. */
export function inViewTransition(): boolean {
  try {
    return document.documentElement.matches(":active-view-transition");
  } catch {
    return false;
  }
}

function fade(el: Box, into: boolean): Animation | undefined {
  if (typeof el.animate !== "function") return undefined;
  const t = timing(into && !reducedMotion() ? "effects-default" : "effects-fast");
  if (!t.duration) return undefined;
  return el.animate(
    { opacity: into ? [0, 1] : [1, 0] },
    { ...t, fill: into ? "none" : "forwards" },
  );
}

/** Fades `el` in once, now (on effects.default; effects.fast under reduced motion). */
export function fadeIn(el: Box): Animation | undefined {
  return inViewTransition() ? undefined : fade(el, true);
}

/** What the desktop window's controls take of a page's top bar at its start (window-chrome.css). */
const BAR_START = "--window-row-inset-start";

/**
 * Fades a box React has just removed out where it stood (on effects.default; effects.fast under
 * reduced motion): it is put back, fixed over its old place, inert and hidden from assistive
 * technology, and removed when its fade ends. Call it from the box's ref cleanup. Under a view
 * transition the photograph already fades it, so it leaves transparent and is not put back. A box
 * still in place when the cleanup's microtask runs (its ref only re-attached) is left as it was.
 */
export function leaveInPlace(el: HTMLElement): void {
  const parent = el.parentNode;
  if (parent === null || typeof el.animate !== "function") return;
  const box = el.getBoundingClientRect();
  if (box.width === 0 || box.height === 0) return;
  // Where its top bar starts, which it reads from beside the sidebar: that may fold with this change.
  const start = getComputedStyle(el).getPropertyValue(BAR_START);
  const t = timing(reducedMotion() ? "effects-fast" : "effects-default");
  if (!t.duration) return;
  const photographed = inViewTransition();
  // It leaves the tree transparent and, unless a view transition fades it, comes back at once,
  // before anything paints, under its fade: no frame shows it gone or at 0.
  const opacity = el.style.opacity;
  el.style.opacity = "0";
  queueMicrotask(() => {
    if (el.isConnected) {
      el.style.opacity = opacity;
      return;
    }
    if (photographed || !parent.isConnected) return;
    for (const frame of el.querySelectorAll("iframe")) frame.remove();
    el.inert = true;
    el.setAttribute("aria-hidden", "true");
    Object.assign(el.style, {
      position: "fixed",
      left: `${box.left}px`,
      top: `${box.top}px`,
      width: `${box.width}px`,
      height: `${box.height}px`,
      margin: "0",
      pointerEvents: "none",
    });
    if (start) el.style.setProperty(BAR_START, start);
    parent.appendChild(el);
    const out = el.animate({ opacity: [1, 0] }, { ...t, fill: "forwards" });
    void out.finished.then(
      () => el.remove(),
      () => el.remove(),
    );
  });
}

/** The finite animations still running in `el`'s subtree, other than its own fade. */
function settling(el: Box, own: Animation): Animation[] {
  return el
    .getAnimations({ subtree: true })
    .filter(
      (a) =>
        a !== own &&
        a.playState === "running" &&
        a.effect?.getComputedTiming().endTime !== Infinity,
    );
}

/**
 * Resolves once nothing finite moves in `el`'s subtree, a motion retargeted on the way included
 * (a few rounds at most, each bounded by the motions it waits on).
 */
async function settled(el: Box, own: Animation): Promise<void> {
  for (let round = 0; round < 4; round++) {
    const moving = settling(el, own);
    if (moving.length === 0) return;
    await Promise.allSettled(moving.map((a) => a.finished));
  }
}

/**
 * Fades the contents of the box given `ref` in whenever `key` changes after the first render. A
 * box that was itself just mounted does not fade: whoever mounted it owns that arrival.
 */
export function useSwapFade(ref: RefObject<Box | null>, key: unknown): void {
  const last = useRef(key);
  const box = useRef<Box | null>(null);
  const running = useRef<Animation | undefined>(undefined);
  useLayoutEffect(() => {
    const el = ref.current;
    const same = el !== null && el === box.current;
    box.current = el;
    if (Object.is(last.current, key)) return;
    last.current = key;
    if (!el || !same || inViewTransition()) return;
    running.current?.cancel();
    running.current = fade(el, true);
  }, [ref, key]);
}

/**
 * Whether the element given `ref` is still mounted: true while `open`, and on after `open` turns
 * false until its fade out ends. Turning `open` back on mid-exit cancels the exit.
 */
export function usePresence(ref: RefObject<Box | null>, open: boolean): boolean {
  const [mounted, setMounted] = useState(open);
  const first = useRef(true);
  const leaving = useRef(false);
  const running = useRef<Animation | undefined>(undefined);
  if (open && !mounted) setMounted(true);
  useLayoutEffect(() => {
    const isFirst = first.current;
    first.current = false;
    const wasLeaving = leaving.current;
    leaving.current = false;
    running.current?.cancel();
    running.current = undefined;
    const el = ref.current;
    if (open) {
      if (!isFirst && !wasLeaving && el) running.current = fade(el, true);
      return;
    }
    if (!mounted) return;
    const out = el ? fade(el, false) : undefined;
    if (!el || !out) {
      setMounted(false);
      return;
    }
    running.current = out;
    leaving.current = true;
    let cancelled = false;
    out.finished
      // Whatever still moves inside it (a ball settling into place) ends before it goes.
      .then(() => settled(el, out))
      .then(
        () => {
          if (!cancelled) setMounted(false);
        },
        () => {},
      );
    return () => {
      cancelled = true;
    };
  }, [ref, open, mounted]);
  return mounted;
}

/** A child `useChildPresence` put back to fade out: not a child of the row's own. */
const ghosts = new WeakSet<Node>();

/** Puts `el`, just removed from `parent`, back over `box` and fades it out there. */
function ghost(el: HTMLElement, parent: HTMLElement, box: DOMRect): void {
  const t = timing("effects-fast");
  if (!t.duration || box.width === 0 || box.height === 0) return;
  ghosts.add(el);
  el.inert = true;
  el.setAttribute("aria-hidden", "true");
  Object.assign(el.style, {
    position: "fixed",
    left: `${box.left}px`,
    top: `${box.top}px`,
    width: `${box.width}px`,
    height: `${box.height}px`,
    margin: "0",
    pointerEvents: "none",
  });
  parent.appendChild(el);
  // A transformed ancestor makes `fixed` relative to itself: correct by where it actually landed.
  const landed = el.getBoundingClientRect();
  if (Math.abs(landed.left - box.left) > 0.5 || Math.abs(landed.top - box.top) > 0.5) {
    el.style.left = `${2 * box.left - landed.left}px`;
    el.style.top = `${2 * box.top - landed.top}px`;
  }
  const out = el.animate({ opacity: [1, 0] }, { ...t, fill: "forwards" });
  void out.finished.then(
    () => el.remove(),
    () => el.remove(),
  );
}

/**
 * Presence for the children of a row React fills (a toolbar's actions, which come and go with a
 * mode): a child element inserted after the row's first render fades in, and one removed fades
 * out where it stood (inert, hidden from assistive technology, gone when its fade ends), as
 * `leaveInPlace` does for a box. Each child's box is read after every commit and on resize, so a
 * removed child leaves from where it was last drawn. Under a view transition neither fades.
 * `mounted` is whether the row itself is drawn, for a row that comes and goes.
 */
export function useChildPresence(ref: RefObject<HTMLElement | null>, mounted = true): void {
  const boxes = useRef(new WeakMap<Element, DOMRect>());
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null || typeof MutationObserver === "undefined") return;
    let raf = 0;
    const measure = () => {
      raf = 0;
      for (const child of el.children) {
        if (!ghosts.has(child)) boxes.current.set(child, child.getBoundingClientRect());
      }
    };
    const scheduleMeasure = () => {
      if (raf === 0) raf = requestAnimationFrame(measure);
    };
    if (!hasNativeResizeObserver()) measure();
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    resize?.observe(el);
    const observer = new MutationObserver((records) => {
      if (inViewTransition()) {
        scheduleMeasure();
        return;
      }
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node instanceof HTMLElement && !ghosts.has(node)) fade(node, true);
        }
        for (const node of record.removedNodes) {
          if (!(node instanceof HTMLElement) || ghosts.has(node) || node.isConnected) continue;
          const box = boxes.current.get(node);
          if (box !== undefined) ghost(node, el, box);
        }
      }
      scheduleMeasure();
    });
    observer.observe(el, { childList: true });
    return () => {
      if (raf !== 0) cancelAnimationFrame(raf);
      observer.disconnect();
      resize?.disconnect();
    };
  }, [ref, mounted]);
}
