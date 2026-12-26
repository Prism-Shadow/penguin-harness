/**
 * Presence for a swap inside boxes that stay (DESIGN.md §Motion): when `key` changes, each box's
 * new contents fade in on effects.default, and what left them goes at once under that fade, so
 * nothing is drawn twice. The timing is the kit's (`fadeIn`, `fadeOut`, `timingOf`: its spring
 * tokens read from the live theme), so no duration is written here; under
 * `prefers-reduced-motion` the fade stays and runs on effects.fast (it never moves anything). The
 * first render never animates.
 */
import { useLayoutEffect, useRef, type RefObject } from "react";
import {
  fadeIn as kitFadeIn,
  fadeOut as kitFadeOut,
  holdClip,
  prefersReducedMotion,
  timingOf,
} from "@prismshadow/penguin-kit";

type Spring = "effects-fast" | "effects-default";

const activeFades = new WeakMap<HTMLElement, Animation>();

/** Reads the spring tokens outside a commit, so a page swap never forces a style recalc. */
export function warmSwapTokens(): void {
  if (typeof document === "undefined") return;
  timingOf(document.documentElement, "effects-default");
}

/** Fades `el` in from transparent on a kit effects spring; effects.fast under reduced motion. */
export function fadeIn(el: HTMLElement, spring: Spring = "effects-default"): Animation | undefined {
  if (typeof el.animate !== "function") return undefined;
  const anim = kitFadeIn(el, spring);
  if (!anim) return undefined;
  activeFades.set(el, anim);
  const clear = () => {
    if (activeFades.get(el) === anim) activeFades.delete(el);
  };
  anim.addEventListener("finish", clear);
  anim.addEventListener("cancel", clear);
  return anim;
}

/**
 * Opens (or, with `out`, closes) `el` on its height between 0 and its own, clipped while it runs,
 * on spatial.default in and spatial.fast out; nothing under reduced motion, where only the fade
 * stays.
 */
export function heightTween(el: HTMLElement, out: boolean): Animation | undefined {
  if (typeof el.animate !== "function" || prefersReducedMotion(el)) return undefined;
  const timing = timingOf(el, out ? "spatial-fast" : "spatial-default");
  if (!timing.duration) return undefined;
  const h = `${el.getBoundingClientRect().height}px`;
  const release = holdClip(el);
  const a = el.animate(
    { height: out ? [h, "0px"] : ["0px", h] },
    { ...timing, fill: out ? "forwards" : "none" },
  );
  a.addEventListener("finish", release);
  a.addEventListener("cancel", release);
  return a;
}

/**
 * Fades `el` out on effects.fast and holds it transparent until the animation is cancelled: the
 * first half of a fade-through, where the old contents leave before the new ones come.
 */
export function fadeOut(el: HTMLElement): Animation | undefined {
  if (typeof el.animate !== "function") return undefined;
  return kitFadeOut(el);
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
