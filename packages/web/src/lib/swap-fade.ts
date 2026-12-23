/**
 * Presence for the shell's own swaps and banners (DESIGN.md §Motion, the motion audit's ML4), on
 * the kit's springs read from its tokens (`--duration-spring-*`, `--ease-spring-*`), so no timing
 * is written here. Under reduced motion only the fades stay, on effects.fast (ML7).
 *
 * - `useSwapFade`: when `key` changes, the box that stays fades its new contents in. What left
 *   goes at once, under the incoming fade, so nothing is drawn twice. The first render never
 *   fades.
 * - `usePresence`: keeps an element mounted while it leaves: it fades out on effects.fast while
 *   its height closes on spatial.fast, then unmounts. It fades in when it comes.
 */
import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { hasNativeRAF } from "./defer-after-paint";
import { leavingClip } from "./leaving-clip";

const SPRING_TOKENS = [
  "--duration-spring-effects-fast",
  "--ease-spring-effects-fast",
  "--duration-spring-effects-default",
  "--ease-spring-effects-default",
  "--duration-spring-spatial-fast",
  "--ease-spring-spatial-fast",
  "--duration-spring-spatial-default",
  "--ease-spring-spatial-default",
] as const;

const tokenCache = new Map<string, string>();
let tokenWatching = false;
let tokenWarmQueued = false;
let reducedQuery: MediaQueryList | null = null;
let reducedMatchMedia: typeof window.matchMedia | null = null;

function warmTokens(): void {
  if (typeof document === "undefined" || !document.documentElement) return;
  const cs = getComputedStyle(document.documentElement);
  for (const name of SPRING_TOKENS) {
    tokenCache.set(name, cs.getPropertyValue(name).trim());
  }
}

function scheduleTokenWarm(): void {
  if (tokenWarmQueued || typeof requestAnimationFrame !== "function") return;
  tokenWarmQueued = true;
  requestAnimationFrame(() => {
    tokenWarmQueued = false;
    if (tokenCache.size === 0) warmTokens();
  });
}

function watchTokens(): void {
  if (tokenWatching || typeof document === "undefined" || typeof MutationObserver === "undefined") {
    return;
  }
  tokenWatching = true;
  const clear = () => {
    tokenCache.clear();
    scheduleTokenWarm();
  };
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

if (typeof window !== "undefined" && typeof document !== "undefined" && hasNativeRAF()) {
  watchTokens();
  scheduleTokenWarm();
}

function token(el: Element, name: string): string {
  if (typeof document !== "undefined") {
    watchTokens();
    const cached = tokenCache.get(name);
    if (cached !== undefined) return cached;
    const cs = getComputedStyle(document.documentElement);
    const value = cs.getPropertyValue(name).trim();
    if (tokenWatching) {
      tokenCache.set(name, value);
      for (const t of SPRING_TOKENS) {
        if (!tokenCache.has(t)) tokenCache.set(t, cs.getPropertyValue(t).trim());
      }
    }
    return value;
  }
  return getComputedStyle(el).getPropertyValue(name).trim();
}

function reduced(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  if (reducedMatchMedia !== window.matchMedia) {
    reducedMatchMedia = window.matchMedia;
    reducedQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  }
  return reducedQuery?.matches ?? false;
}

function timing(el: Element, spring: string): KeyframeAnimationOptions {
  return {
    duration: ms(token(el, `--duration-spring-${spring}`)),
    easing: token(el, `--ease-spring-${spring}`) || "linear",
  };
}

/** The kit spring's duration in ms, read from its token on `el` (0 when it has none). */
export function springMs(el: Element, spring: string): number {
  return ms(token(el, `--duration-spring-${spring}`));
}

function ms(value: string): number {
  const n = parseFloat(value);
  if (Number.isNaN(n)) return 0;
  return value.endsWith("ms") ? n : n * 1000;
}

/** Fades `el` in from transparent on the kit's `effects-<speed>` spring; null when it cannot. */
export function fadeIn(
  el: HTMLElement,
  speed: "fast" | "default" | "slow" = "default",
): Animation | null {
  if (typeof el.animate !== "function") return null;
  const t = timing(el, `effects-${reduced() ? "fast" : speed}`);
  if (!t.duration) return null;
  return el.animate({ opacity: [0, 1] }, t);
}

/** Fades the box at `ref` in whenever `key` changes after the first render. */
export function useSwapFade(
  ref: RefObject<HTMLElement | null>,
  key: unknown,
  speed: "fast" | "default" | "slow" = "default",
): void {
  const last = useRef(key);
  useLayoutEffect(() => {
    if (Object.is(last.current, key)) return;
    last.current = key;
    const el = ref.current;
    if (el === null) return;
    const animation = fadeIn(el, speed);
    return () => animation?.cancel();
  }, [ref, key, speed]);
}

/**
 * The box closing to nothing. Its padding and border close with its height, which stops at their
 * sum otherwise: the box would stand there until it is taken out, and then jump. So does the space
 * over it, for a box that leaves together with a row above it.
 */
function closing(el: HTMLElement): PropertyIndexedKeyframes {
  const style = getComputedStyle(el);
  return {
    height: [`${el.getBoundingClientRect().height}px`, "0px"],
    marginTop: [style.marginTop, "0px"],
    paddingTop: [style.paddingTop, "0px"],
    paddingBottom: [style.paddingBottom, "0px"],
    borderTopWidth: [style.borderTopWidth, "0px"],
    borderBottomWidth: [style.borderBottomWidth, "0px"],
    overflow: ["clip", "clip"],
  };
}

/**
 * Whether the element at `ref` is still mounted for `show`: true while shown and while its exit
 * runs. Render the element while this is true, with `inert` while `show` is false.
 */
export function usePresence(ref: RefObject<HTMLElement | null>, show: boolean): boolean {
  const [mounted, setMounted] = useState(show);
  if (show && !mounted) setMounted(true);
  const first = useRef(true);
  useLayoutEffect(() => {
    const el = ref.current;
    const wasFirst = first.current;
    first.current = false;
    if (el === null || typeof el.animate !== "function") {
      if (!show) setMounted(false);
      return;
    }
    if (show) {
      if (wasFirst) return;
      const animation = fadeIn(el);
      return () => animation?.cancel();
    }
    const fade = timing(el, "effects-fast");
    if (!fade.duration) {
      setMounted(false);
      return;
    }
    const running = [
      el.animate({ opacity: [getComputedStyle(el).opacity, "0"] }, { ...fade, fill: "forwards" }),
    ];
    if (!reduced()) {
      running.push(el.animate(closing(el), { ...timing(el, "spatial-fast"), fill: "forwards" }));
    }
    let live = true;
    void Promise.all(running.map((a) => a.finished)).then(
      () => live && setMounted(false),
      () => undefined,
    );
    return () => {
      live = false;
      for (const a of running) a.cancel();
    };
  }, [ref, show]);
  return mounted;
}

/**
 * Lets a box React has just removed fade out where it stood, on the kit's effects.default spring
 * (effects.fast under reduced motion), above what replaced it. Call it before the removal (an
 * unmount's layout cleanup runs while the box is still in the document): once the commit is done
 * the same element goes back to its place as an inert, fixed overlay, fades, and leaves. Frames
 * inside are dropped first, since putting one back would load it again. When the box was not
 * removed after all (a development remount), or was not on screen, nothing happens.
 */
export function leaveInPlace(el: HTMLElement | null): void {
  const parent = el?.parentNode ?? null;
  if (el === null || parent === null || el.inert || typeof el.animate !== "function") return;
  const style = getComputedStyle(el);
  const from = parseFloat(style.opacity);
  // Not on screen (hidden, or already faded out): it can just go.
  if (style.visibility === "hidden" || !(from > 0)) return;
  const box = el.getBoundingClientRect();
  const clipPath = leavingClip(el);
  // It leaves at its fade's end state: nothing paints between here and its return below.
  const opacity = el.style.opacity;
  el.style.opacity = "0";
  queueMicrotask(() => {
    // Still in the document (a development remount), or gone with a box around it that leaves
    // on its own: it stays as it was.
    if (el.parentNode !== null || !parent.isConnected) {
      el.style.opacity = opacity;
      return;
    }
    const t = timing(document.documentElement, `effects-${reduced() ? "fast" : "default"}`);
    if (!t.duration) return;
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
      clipPath,
      pointerEvents: "none",
      opacity: "0",
    });
    parent.appendChild(el);
    const fade = el.animate({ opacity: [from, 0] }, { ...t, fill: "forwards" });
    void fade.finished.then(
      () => el.remove(),
      () => el.remove(),
    );
  });
}
