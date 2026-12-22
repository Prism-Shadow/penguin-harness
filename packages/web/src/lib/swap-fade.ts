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
      const height = el.getBoundingClientRect().height;
      running.push(
        el.animate(
          { height: [`${height}px`, "0px"], overflow: ["clip", "clip"] },
          { ...timingOf(el, "spatial-fast"), fill: "forwards" },
        ),
      );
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

/** A view transition already moves the whole page: a second fade under it would double it. */
function inViewTransition(): boolean {
  try {
    return document.documentElement.matches(":active-view-transition");
  } catch {
    return false;
  }
}

/** On a page that is leaving, while its fade runs: a removed one put back, or a slot. */
export const LEAVING = "data-leaving";

/**
 * One page leaves an area at a time: when `leaver` starts, a page still fading out in the same
 * area from an earlier change is finished at once, so two old pages are never drawn over each
 * other. Pages that leave together (a conversation and the app docked beside it) both fade.
 */
export function finishEarlierLeaves(area: ParentNode, leaver: Element): void {
  for (const page of area.querySelectorAll(`:scope > [${LEAVING}]`)) {
    if (page === leaver || typeof page.getAnimations !== "function") continue;
    // The page's own fade; one at 0 began with this change.
    for (const fade of page.getAnimations()) if (Number(fade.currentTime) > 0) fade.finish();
  }
}

/**
 * Lets a box React has just removed fade out where it stood, on the kit's effects.fast spring (an
 * exit), above what replaced it. Call it before the removal (an unmount's layout cleanup runs
 * while the box is still in the document): once the commit is done the same element goes back to
 * its place as an inert, fixed overlay, fades from the strength it was drawn at, and leaves.
 * Frames inside are dropped first, since putting one back would load it again. When the box was
 * not removed after all (a development remount), or was not on screen (hidden, or already faded
 * out), nothing happens. Whether it is on screen is read from what is drawn, never from `inert`:
 * a page slot turns inert the moment it stops being the shown page, while its fade still runs.
 * A box on its way in leaves from the strength it had reached, and one leaving earlier in the same
 * parent is finished first (`finishEarlierLeaves`). Under a view transition the photograph already
 * fades it, so it leaves transparent and is not put back; nor is it when `cut` says, once the
 * removal is done, that it gives way at once.
 */
export function leaveInPlace(
  el: HTMLElement | null,
  cut: (parent: ParentNode) => boolean = () => false,
): void {
  const parent = el?.parentNode ?? null;
  if (el === null || parent === null || typeof el.animate !== "function") return;
  const style = getComputedStyle(el);
  const from = parseFloat(style.opacity);
  // Not on screen (hidden, or already faded out): it can just go.
  if (style.visibility === "hidden" || !(from > 0)) return;
  const box = el.getBoundingClientRect();
  const photographed = inViewTransition();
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
    const t = timingOf(document.documentElement, "effects-fast");
    if (photographed || cut(parent) || !t.duration) return;
    finishEarlierLeaves(parent, el);
    for (const frame of el.querySelectorAll("iframe")) frame.remove();
    el.inert = true;
    el.setAttribute("aria-hidden", "true");
    el.setAttribute(LEAVING, "");
    Object.assign(el.style, {
      position: "fixed",
      left: `${box.left}px`,
      top: `${box.top}px`,
      width: `${box.width}px`,
      height: `${box.height}px`,
      margin: "0",
      pointerEvents: "none",
      // The slot's own opacity transition stands down: the fade below runs from where it was.
      transition: "none",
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
