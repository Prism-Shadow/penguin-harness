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
import {
  fadeIn as kitFadeIn,
  fadeOut,
  prefersReducedMotion,
  timingOf,
} from "@prismshadow/penguin-kit";
import { leavingClip } from "./leaving-clip";

/** The kit spring's duration in ms, read from its token (0 when it has none). */
export function springMs(el: Element, spring: string): number {
  return Number(timingOf(el, spring).duration) || 0;
}

/** Fades `el` in from transparent on the kit's `effects-<speed>` spring; null when it cannot. */
export function fadeIn(
  el: HTMLElement,
  speed: "fast" | "default" | "slow" = "default",
): Animation | null {
  if (typeof el.animate !== "function") return null;
  return kitFadeIn(el, `effects-${speed}`) ?? null;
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
    const out = fadeOut(el);
    if (!out) {
      setMounted(false);
      return;
    }
    const running = [out];
    if (!prefersReducedMotion(el)) {
      running.push(el.animate(closing(el), { ...timingOf(el, "spatial-fast"), fill: "forwards" }));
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
 * Calls `done` in `ms`, when the page that left in `slot` need not be drawn any more; not while it
 * still stands in for the one arriving (`data-stands`, page-switch.ts). Returns its cancel.
 */
export function onceLeft(slot: () => Element | null, ms: number, done: () => void): () => void {
  let timer = setTimeout(function check() {
    if (slot()?.hasAttribute("data-stands")) timer = setTimeout(check, ms);
    else done();
  }, ms);
  return () => clearTimeout(timer);
}

/** A view transition already moves the whole page: a second fade under it would double it. */
function inViewTransition(): boolean {
  try {
    return document.documentElement.matches(":active-view-transition");
  } catch {
    return false;
  }
}

/**
 * Lets a box React has just removed fade out where it stood: the exit of a fade-through
 * (effects.through, DESIGN.md §Motion), under what replaced it when that is positioned. Call it before the removal (an unmount's
 * layout cleanup runs while the box is still in the document): once the commit is done the same
 * element goes back as an inert, fixed picture of itself, fades from the strength it was drawn
 * at, and goes. Frames inside are dropped first, since putting one back would load it again.
 *
 * Nothing happens when the box was not removed after all (a development remount), was not on
 * screen (hidden, or already faded out: read from what is drawn, since a page slot turns inert
 * while its fade still runs), leaves under a view transition (the photograph fades it), or is to
 * go at once (`cut`, asked once the change is done).
 */
export function leaveInPlace(
  el: HTMLElement | null,
  cut: (parent: ParentNode) => boolean = () => false,
): void {
  const parent = el?.parentNode ?? null;
  if (el === null || parent === null || typeof el.animate !== "function") return;
  const style = getComputedStyle(el);
  const from = parseFloat(style.opacity);
  if (style.visibility === "hidden" || !(from > 0)) return;
  const box = el.getBoundingClientRect();
  const photographed = inViewTransition();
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
    const t = timingOf(document.documentElement, "effects-through");
    if (photographed || cut(parent) || !t.duration) return;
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
      // The slot's own opacity transition stands down: the fade below runs from where it was.
      transition: "none",
      opacity: "0",
    });
    // First among its siblings, so a positioned box that arrives is drawn over it.
    parent.insertBefore(el, parent.firstChild);
    const fade = el.animate({ opacity: [from, 0] }, { ...t, fill: "forwards" });
    void fade.finished.then(
      () => el.remove(),
      () => el.remove(),
    );
  });
}
