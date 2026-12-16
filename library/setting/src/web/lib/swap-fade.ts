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

function toMs(value: string): number {
  const n = Number.parseFloat(value);
  if (Number.isNaN(n)) return 0;
  return value.endsWith("ms") ? n : n * 1000;
}

function reduced(el: Element): boolean {
  return (
    el.ownerDocument.defaultView?.matchMedia("(prefers-reduced-motion: reduce)").matches ?? false
  );
}

/** Fades `el` in from transparent on a kit effects spring; effects.fast under reduced motion. */
export function fadeIn(el: HTMLElement, spring: Spring = "effects-default"): Animation | undefined {
  if (typeof el.animate !== "function") return undefined;
  const style = getComputedStyle(el);
  const name = reduced(el) ? "effects-fast" : spring;
  const duration = toMs(style.getPropertyValue(`--duration-spring-${name}`).trim());
  if (!duration) return undefined;
  const easing = style.getPropertyValue(`--ease-spring-${name}`).trim() || "ease-out";
  return el.animate({ opacity: ["0", style.opacity || "1"] }, { duration, easing });
}

/** The kit spring `family-speed` as Web Animations timing, from the CSS tokens. */
function timingOf(el: Element, name: string): { duration: number; easing: string } {
  const style = getComputedStyle(el);
  return {
    duration: toMs(style.getPropertyValue(`--duration-spring-${name}`).trim()),
    easing: style.getPropertyValue(`--ease-spring-${name}`).trim() || "ease-out",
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
  const style = getComputedStyle(el);
  const duration = toMs(style.getPropertyValue("--duration-spring-effects-fast").trim());
  if (!duration) return undefined;
  const easing = style.getPropertyValue("--ease-spring-effects-fast").trim() || "ease-out";
  return el.animate(
    { opacity: [style.opacity || "1", "0"] },
    { duration, easing, fill: "forwards" },
  );
}

/** Fades the boxes' new contents in whenever `key` changes (never on the first render). */
export function useSwapFade(
  boxes: ReadonlyArray<RefObject<HTMLElement | null> | HTMLElement | null>,
  key: unknown,
): void {
  const last = useRef(key);
  const running = useRef<Animation[]>([]);
  useLayoutEffect(() => {
    if (Object.is(last.current, key)) return;
    last.current = key;
    for (const a of running.current) a.cancel();
    running.current = [];
    for (const box of boxes) {
      const el = box instanceof HTMLElement || box === null ? box : box.current;
      if (!el) continue;
      const a = fadeIn(el);
      if (a) running.current.push(a);
    }
  });
}

/**
 * Fades `el` in each time it goes from empty to filled while no swap is fading it already: for a
 * slot that other components portal into (the paged dialog's fixed action row).
 */
export function useFillFade(el: HTMLElement | null): void {
  useLayoutEffect(() => {
    if (!el || typeof MutationObserver === "undefined") return;
    let filled = el.childElementCount > 0;
    const observer = new MutationObserver(() => {
      const now = el.childElementCount > 0;
      const fading =
        typeof el.getAnimations === "function" &&
        el.getAnimations().some((a) => a.playState === "running");
      if (now && !filled && !fading) fadeIn(el);
      filled = now;
    });
    observer.observe(el, { childList: true });
    return () => observer.disconnect();
  }, [el]);
}
