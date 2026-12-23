/**
 * Presence for the dock's swaps (DESIGN.md §Motion): the start page trading places with the tabs
 * and their bodies, a tab arriving in the strip. The dock's own open and close are the kit
 * `Dock`'s size transition; these are the contents of a surface that stays.
 *
 * Web Animations on the kit's spring tokens read from the stylesheet (`--duration-spring-*`,
 * `--ease-spring-*`), so no timing is written here: React owns these nodes' classNames, and a
 * re-render mid-motion cannot strip an animation. Under `prefers-reduced-motion` only the fade
 * stays, on effects.fast. The first render never animates.
 */
import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";

import { tokenEase, tokenMs } from "../lib/motion-token";

/** A kit spring (`effects-default`, `effects-fast`) as Web Animations timing. */
function springTiming(spring: string): KeyframeAnimationOptions {
  return {
    duration: tokenMs(`--duration-spring-${spring}`),
    easing: tokenEase(`--ease-spring-${spring}`),
  };
}

/**
 * Fades `el` in from transparent on effects.default (effects.fast under reduced motion), or with
 * `out` to transparent on effects.fast, held there until the node goes. With `afterOut`, an
 * entrance waits, transparent, for an exit in the same place to have all but ended (`fadeThroughWaitMs`): a
 * fade-through, so two panels' texts are never drawn over each other.
 */
export function fade(el: Element, out = false, afterOut = false): Animation | undefined {
  if (typeof el.animate !== "function") return undefined;
  const reduce =
    el.ownerDocument.defaultView?.matchMedia("(prefers-reduced-motion: reduce)").matches ?? false;
  const timing = springTiming(out || reduce ? "effects-fast" : "effects-default");
  if (!timing.duration) return undefined;
  if (out) return el.animate({ opacity: ["1", "0"] }, { ...timing, fill: "forwards" });
  return el.animate(
    { opacity: ["0", "1"] },
    afterOut ? { ...timing, delay: fadeThroughWaitMs(), fill: "backwards" } : timing,
  );
}

/**
 * How long an entrance waits for an exit fade in its place: half of effects.fast, where the
 * spring is already past 95% (the old text is all but gone), so the new one comes in soon after
 * the press rather than after a blank beat.
 */
export function fadeThroughWaitMs(): number {
  return tokenMs("--duration-spring-effects-fast") / 2;
}

/**
 * A box whose contents swap in place: when `key` changes, the box fades its new contents in.
 * What left goes at once, under the incoming fade, so nothing is drawn twice.
 */
export function useSwapFade(ref: RefObject<HTMLElement | null>, key: unknown): void {
  const last = useRef(key);
  const running = useRef<Animation | undefined>(undefined);
  useLayoutEffect(() => {
    if (Object.is(last.current, key)) return;
    last.current = key;
    const el = ref.current;
    if (!el) return;
    running.current?.cancel();
    running.current = fade(el);
  }, [ref, key]);
}

/**
 * Resolves once nothing inside `el` is animating but `except` (its own held fade-out): a faded-out
 * part can still be moving under its fade (the launcher's ball following a column that a dock is
 * narrowing), and it goes when that motion ends rather than in the middle of it. Bounded: a part
 * that keeps starting motions goes within a second.
 */
async function settled(el: Element, except: Animation): Promise<void> {
  const until = performance.now() + 1000;
  while (performance.now() < until) {
    const moving = el
      .getAnimations({ subtree: true })
      .filter(
        (a) =>
          a !== except &&
          a.playState === "running" &&
          a.effect?.getTiming().iterations !== Infinity,
      );
    if (moving.length === 0) return;
    await Promise.allSettled(moving.map((a) => a.finished));
  }
}

/**
 * Keeps a conditionally shown part mounted while it fades out: render it while the returned value
 * is true and give its box `ref`; with `child`, the box is a `display: contents` wrapper and its
 * first child is what fades. It fades in when `show` turns from false to true (not on the first
 * render, from null, which is not known yet, nor when the page around it comes back on screen) and
 * out on effects.fast before it unmounts; turning `show` back on mid-exit cancels the exit.
 */
export function useFadePresence(
  ref: RefObject<HTMLElement | null>,
  show: boolean | null,
  child = false,
): boolean {
  const [mounted, setMounted] = useState(show === true);
  const was = useRef(show);
  const leaving = useRef(false);
  const running = useRef<Animation | undefined>(undefined);
  if (show && !mounted) setMounted(true);
  useLayoutEffect(() => {
    const arrives = show === true && was.current === false;
    was.current = show;
    const wasLeaving = leaving.current;
    leaving.current = false;
    running.current?.cancel();
    running.current = undefined;
    const box = ref.current;
    const el = child ? (box?.firstElementChild ?? null) : box;
    if (show) {
      // Back on mid-exit: the exit is cancelled and the part is simply there again.
      if (arrives && !wasLeaving && el) running.current = fade(el);
      return;
    }
    if (!mounted) return;
    const out = el ? fade(el, true) : undefined;
    if (!out) {
      setMounted(false);
      return;
    }
    running.current = out;
    leaving.current = true;
    let cancelled = false;
    out.finished
      .then(() => (el ? settled(el, out) : undefined))
      .then(
        () => {
          // Gone in the frame its fade ends (and whatever still moves inside it, unseen), not a
          // render later.
          if (!cancelled) flushSync(() => setMounted(false));
        },
        () => {},
      );
    return () => {
      cancelled = true;
    };
  }, [ref, show, mounted, child]);
  return mounted;
}
