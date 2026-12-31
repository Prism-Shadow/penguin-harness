/**
 * Fades of the library pages, on the kit's `fadeIn` and `fadeOut`, for boxes and rows whose
 * contents React changes. Nothing fades on the first render.
 */
import { useLayoutEffect, useRef, type RefObject } from "react";
import {
  fadeIn,
  fadeOut,
  prefersReducedMotion,
  timingOf,
  usePresence as useKitPresence,
} from "@prismshadow/penguin-kit";
import { hasNativeResizeObserver } from "@prismshadow/penguin-web/internal";

/** The kit's `usePresence`, which fades an icon as well as a box. */
export const usePresence = useKitPresence as (
  ref: RefObject<HTMLElement | SVGElement | null>,
  open: boolean,
) => boolean;

/** A spring token's duration and easing, read from the live theme (0ms when the theme has none). */
export function timing(
  spring: "effects-fast" | "effects-default" | "spatial-default",
): KeyframeAnimationOptions {
  return timingOf(document.documentElement, spring);
}

export function reducedMotion(): boolean {
  return typeof document !== "undefined" && prefersReducedMotion(document.documentElement);
}

/** A view transition already moves the whole page: a second fade under it would double it. */
export function inViewTransition(): boolean {
  try {
    return document.documentElement.matches(":active-view-transition");
  } catch {
    return false;
  }
}

/** Fades `el` in; a test's document has no animations. */
const arrive = (el: HTMLElement) => (typeof el.animate === "function" ? fadeIn(el) : undefined);

/**
 * Fades the contents of the box given `ref` in whenever `key` changes; what left them goes at once.
 * A box that was itself just mounted does not fade: whoever mounted it owns that arrival.
 */
export function useSwapFade(ref: RefObject<HTMLElement | null>, key: unknown): void {
  const last = useRef(key);
  const box = useRef<HTMLElement | null>(null);
  const running = useRef<Animation | undefined>(undefined);
  useLayoutEffect(() => {
    const el = ref.current;
    const same = el !== null && el === box.current;
    box.current = el;
    if (Object.is(last.current, key)) return;
    last.current = key;
    if (!same || inViewTransition()) return;
    running.current?.cancel();
    running.current = arrive(el);
  }, [ref, key]);
}

/** Children put back to fade out: not children of the row's own. */
const ghosts = new WeakSet<Node>();

/** Puts `el`, just removed from `parent`, back over `box` and fades it out there. */
function ghost(el: HTMLElement, parent: HTMLElement, box: DOMRect): void {
  if (!timing("effects-fast").duration || box.width === 0 || box.height === 0) return;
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
  const gone = () => el.remove();
  void fadeOut(el)?.finished.then(gone, gone);
}

/**
 * Fades the children of a row React fills (a toolbar's actions, which come and go with a mode): one
 * that is added fades in, one that is removed fades out where it stood. Not under a view transition,
 * nor while the sidebar folds, which fades them itself (packages/web/src/web-app/fold-forms.ts).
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
      if (inViewTransition() || el.closest("[data-page-folding]") !== null) {
        scheduleMeasure();
        return;
      }
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node instanceof HTMLElement && !ghosts.has(node)) arrive(node);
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
