/**
 * Presence for a swap inside boxes that stay (DESIGN.md §Motion): when `key` changes, each box's
 * new contents fade in on effects.default, and what left them goes at once under that fade, so
 * nothing is drawn twice. The timing is the kit's spring tokens read from the stylesheet
 * (`--duration-spring-*`, `--ease-spring-*`), so no duration is written here; under
 * `prefers-reduced-motion` the fade stays and runs on effects.fast (it never moves anything). The
 * first render never animates.
 *
 * The kit runs the same Web Animations swap for its own parts (`lib/presence.ts`), which it does
 * not export; this is that swap for the settings pages.
 */
import { useLayoutEffect, useRef, type RefObject } from "react";

type Spring = "effects-fast" | "effects-default";

const tokenCache = new Map<string, string>();
let tokenWatching = false;
let reducedQuery: MediaQueryList | null = null;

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
  try {
    reducedQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    reducedQuery.addEventListener?.("change", clear);
  } catch {
    reducedQuery = null;
  }
}

function readToken(el: Element, name: string): string {
  if (typeof document !== "undefined") {
    watchTokens();
    const cached = tokenCache.get(name);
    if (cached !== undefined) return cached;
    const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    if (tokenWatching) tokenCache.set(name, value);
    return value;
  }
  return getComputedStyle(el).getPropertyValue(name).trim();
}

function toMs(value: string): number {
  const n = Number.parseFloat(value);
  if (Number.isNaN(n)) return 0;
  return value.endsWith("ms") ? n : n * 1000;
}

function reduced(el: Element): boolean {
  if (reducedQuery) return reducedQuery.matches;
  return (
    el.ownerDocument.defaultView?.matchMedia("(prefers-reduced-motion: reduce)").matches ?? false
  );
}

const activeFades = new WeakMap<HTMLElement, Animation>();

/** Pre-populates the spring token cache outside a commit so page swaps never force style recalc. */
export function warmSwapTokens(): void {
  if (typeof document === "undefined") return;
  readToken(document.documentElement, "--duration-spring-effects-default");
  readToken(document.documentElement, "--ease-spring-effects-default");
  readToken(document.documentElement, "--duration-spring-effects-fast");
  readToken(document.documentElement, "--ease-spring-effects-fast");
}

/** Fades `el` in from transparent on a kit effects spring; effects.fast under reduced motion. */
export function fadeIn(el: HTMLElement, spring: Spring = "effects-default"): Animation | undefined {
  if (typeof el.animate !== "function") return undefined;
  const name = reduced(el) ? "effects-fast" : spring;
  const duration = toMs(readToken(el, `--duration-spring-${name}`));
  if (!duration) return undefined;
  const easing = readToken(el, `--ease-spring-${name}`) || "ease-out";
  const anim = el.animate({ opacity: ["0", el.style.opacity || "1"] }, { duration, easing });
  activeFades.set(el, anim);
  const clear = () => {
    if (activeFades.get(el) === anim) activeFades.delete(el);
  };
  anim.addEventListener("finish", clear);
  anim.addEventListener("cancel", clear);
  return anim;
}

/** The kit spring `family-speed` as Web Animations timing, from the CSS tokens. */
function timingOf(el: Element, name: string): { duration: number; easing: string } {
  return {
    duration: toMs(readToken(el, `--duration-spring-${name}`)),
    easing: readToken(el, `--ease-spring-${name}`) || "ease-out",
  };
}

/**
 * Opens (or, with `out`, closes) `el` on its height between 0 and its own, clipped while it runs,
 * on spatial.default in and spatial.fast out; nothing under reduced motion, where only the fade
 * stays.
 */
export function heightTween(el: HTMLElement, out: boolean): Animation | undefined {
  if (typeof el.animate !== "function" || reduced(el)) return undefined;
  const timing = timingOf(el, out ? "spatial-fast" : "spatial-default");
  if (!timing.duration) return undefined;
  const h = `${el.getBoundingClientRect().height}px`;
  const overflow = el.style.overflow;
  el.style.overflow = "clip";
  const a = el.animate(
    { height: out ? [h, "0px"] : ["0px", h] },
    { ...timing, fill: out ? "forwards" : "none" },
  );
  const restore = () => {
    el.style.overflow = overflow;
  };
  a.addEventListener("finish", restore);
  a.addEventListener("cancel", restore);
  return a;
}

/**
 * Fades `el` out on effects.fast and holds it transparent until the animation is cancelled: the
 * first half of a fade-through, where the old contents leave before the new ones come.
 */
export function fadeOut(el: HTMLElement): Animation | undefined {
  if (typeof el.animate !== "function") return undefined;
  const duration = toMs(readToken(el, "--duration-spring-effects-fast"));
  if (!duration) return undefined;
  const easing = readToken(el, "--ease-spring-effects-fast") || "ease-out";
  return el.animate({ opacity: "0" }, { duration, easing, fill: "forwards" });
}

/** Fades the boxes' new contents in whenever `key` changes (never on the first render). */
export function useSwapFade(
  boxes: ReadonlyArray<RefObject<HTMLElement | null> | HTMLElement | null>,
  key: unknown,
): void {
  const last = useRef(key);
  const running = useRef<Animation[]>([]);
  const boxesRef = useRef(boxes);
  boxesRef.current = boxes;
  useLayoutEffect(() => {
    if (Object.is(last.current, key)) return;
    last.current = key;
    for (const a of running.current) a.cancel();
    running.current = [];
    for (const box of boxesRef.current) {
      const el = box instanceof HTMLElement || box === null ? box : box.current;
      if (!el) continue;
      const a = fadeIn(el);
      if (a) running.current.push(a);
    }
  }, [key]);
}

/** Attaches fill-fade observation directly to a DOM element (used with callback refs). */
export function observeFillFade(el: HTMLElement): () => void {
  if (typeof MutationObserver === "undefined") return () => {};
  let filled = el.childElementCount > 0;
  let armed = typeof requestAnimationFrame !== "function";
  let armFrame = 0;
  if (!armed) {
    armFrame = requestAnimationFrame(() => {
      armFrame = 0;
      armed = true;
      filled = el.childElementCount > 0;
    });
  }
  const observer = new MutationObserver(() => {
    const now = el.childElementCount > 0;
    if (armed && now && !filled) {
      const fading = activeFades.get(el)?.playState === "running";
      if (!fading) fadeIn(el);
    }
    filled = now;
  });
  observer.observe(el, { childList: true });
  return () => {
    if (armFrame) cancelAnimationFrame(armFrame);
    observer.disconnect();
  };
}

/**
 * Fades `el` in each time it goes from empty to filled while no swap is fading it already: for a
 * slot that other components portal into (the paged dialog's fixed action row).
 */
export function useFillFade(el: HTMLElement | null): void {
  useLayoutEffect(() => {
    if (!el) return;
    return observeFillFade(el);
  }, [el]);
}
