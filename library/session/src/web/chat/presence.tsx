/**
 * Presence for the composer's notices and the toolbar's marks (DESIGN.md §Motion, presence): a
 * conditionally shown block keeps its place in the tree while it leaves, so a dismissed notice
 * fades out and the rows around it close up instead of jumping, and an arriving one fades in
 * while it opens. `useSwapFade` is the swap inside a box that stays (spinner → hourglass): the
 * new contents fade in over the old place.
 *
 * Timing is the kit's spring tokens, read from the theme (lib/motion-token.ts): an entrance fades on
 * effects.default and opens on spatial.default, an exit fades on effects.fast and closes on
 * spatial.fast. Under reduced motion nothing moves or resizes; the fades stay, on effects.fast.
 * The first render never animates: nothing animates on load.
 */
import {
  useLayoutEffect,
  useRef,
  useState,
  type HTMLAttributes,
  type ReactNode,
  type RefObject,
} from "react";
import { flushSync } from "react-dom";

import { reducedMotion, tokenEase, tokenMs } from "../lib/motion-token";

type Spring = "effects-fast" | "effects-default" | "spatial-fast" | "spatial-default";

function timing(spring: Spring): KeyframeAnimationOptions {
  return {
    duration: tokenMs(`--duration-spring-${spring}`),
    easing: tokenEase(`--ease-spring-${spring}`),
  };
}

function fade(el: HTMLElement, into: boolean): Animation | undefined {
  const t = timing(into && !reducedMotion() ? "effects-default" : "effects-fast");
  if (!t.duration) return undefined;
  return el.animate(
    { opacity: into ? [0, 1] : [1, 0] },
    { ...t, fill: into ? "none" : "forwards" },
  );
}

// How many height tweens hold an element's overflow at `clip`, and the value to give back when the
// last one ends. Counted, because a cancelled tween's event arrives after its successor started.
const clipped = new WeakMap<HTMLElement, { n: number; overflow: string }>();

function clip(el: HTMLElement): () => void {
  const held = clipped.get(el) ?? { n: 0, overflow: el.style.overflow };
  if (held.n === 0) el.style.overflow = "clip";
  held.n += 1;
  clipped.set(el, held);
  let done = false;
  return () => {
    if (done) return;
    done = true;
    held.n -= 1;
    if (held.n === 0) {
      el.style.overflow = held.overflow;
      clipped.delete(el);
    }
  };
}

function resize(el: HTMLElement, into: boolean): Animation | undefined {
  if (reducedMotion()) return undefined;
  const t = timing(into ? "spatial-default" : "spatial-fast");
  if (!t.duration) return undefined;
  const h = `${el.getBoundingClientRect().height}px`;
  const release = clip(el);
  const a = el.animate(
    { height: into ? ["0px", h] : [h, "0px"] },
    { ...t, fill: into ? "none" : "forwards" },
  );
  a.addEventListener("finish", release);
  a.addEventListener("cancel", release);
  return a;
}

/**
 * Whether the element given `ref` is still mounted: true while `open`, and on after `open` turns
 * false until its exit ends. Turning `open` back on mid-exit cancels the exit; a render during
 * the exit leaves it running.
 */
export function usePresence(
  ref: RefObject<HTMLElement | null>,
  open: boolean,
  height: boolean,
): boolean {
  const [mounted, setMounted] = useState(open);
  const first = useRef(true);
  const leaving = useRef(false);
  const exit = useRef(0);
  const running = useRef<Animation[]>([]);
  if (open && !mounted) setMounted(true);
  // A page kept alive off screen runs its layout effects again when it is shown: that is its first
  // frame, and what it shows stands there without an entrance, like on the first render.
  useLayoutEffect(
    () => () => {
      first.current = true;
    },
    [],
  );
  useLayoutEffect(() => {
    const isFirst = first.current;
    first.current = false;
    // Still closing and still meant to: the exit under way goes on.
    if (!open && leaving.current) return;
    const wasLeaving = leaving.current;
    leaving.current = false;
    exit.current += 1;
    for (const a of running.current) a.cancel();
    running.current = [];
    const el = ref.current;
    if (!el || typeof el.animate !== "function") {
      if (!open && mounted) setMounted(false);
      return;
    }
    if (open) {
      if (isFirst || wasLeaving) return;
      const add = (a: Animation | undefined) => void (a && running.current.push(a));
      add(fade(el, true));
      // Measured once what the contents add as they are laid out is there too, still before the
      // first frame: a height taken here would end short of theirs, and jump.
      const token = exit.current;
      if (height) queueMicrotask(() => exit.current === token && add(resize(el, true)));
      return;
    }
    if (!mounted) return;
    if (isFirst) {
      setMounted(false);
      return;
    }
    const anims = [fade(el, false), height ? resize(el, false) : undefined].filter(
      (a): a is Animation => a !== undefined,
    );
    if (anims.length === 0) {
      setMounted(false);
      return;
    }
    running.current = anims;
    leaving.current = true;
    const token = exit.current;
    void Promise.all(anims.map((a) => a.finished)).then(
      () => {
        if (exit.current !== token) return;
        leaving.current = false;
        running.current = [];
        // Gone in the frame its fade ends, not a render later.
        flushSync(() => setMounted(false));
      },
      () => {},
    );
  }, [open, mounted, height, ref]);
  return mounted;
}

/**
 * Shows `children` while `show`, in a box that fades and (with `height`, the default) opens and
 * closes on its height; while it leaves it keeps the children it last had. Spacing that should
 * close up with it (a notice's bottom margin) belongs on `className`, the box's own.
 */
export function Presence({
  show,
  height = true,
  inline = false,
  children,
  ...props
}: Omit<HTMLAttributes<HTMLElement>, "children"> & {
  show: boolean;
  height?: boolean;
  /** A `span` instead of a `div`, for a mark inside a line. */
  inline?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLElement | null>(null);
  const last = useRef<ReactNode>(children);
  if (show) last.current = children;
  const mounted = usePresence(ref, show, height);
  if (!mounted) return null;
  const content = show ? children : last.current;
  return inline ? (
    <span ref={ref as RefObject<HTMLSpanElement>} {...props}>
      {content}
    </span>
  ) : (
    <div ref={ref as RefObject<HTMLDivElement>} {...props}>
      {content}
    </div>
  );
}

/**
 * A swap inside a box that stays: when `key` changes, the box given `ref` fades its new contents
 * in (what left goes at once, under the incoming fade, so nothing is drawn twice). The first
 * render never animates.
 */
export function useSwapFade(ref: RefObject<HTMLElement | null>, key: unknown): void {
  const lastKey = useRef(key);
  const shown = useRef(false);
  useLayoutEffect(
    () => () => {
      shown.current = false;
    },
    [],
  );
  useLayoutEffect(() => {
    const el = ref.current;
    if (!shown.current) {
      shown.current = true;
      lastKey.current = key;
      return;
    }
    if (Object.is(lastKey.current, key)) return;
    lastKey.current = key;
    if (!el || typeof el.animate !== "function") return;
    fade(el, true);
  }, [key, ref]);
}

/**
 * A box that stays while what it holds is swapped (`swapKey` names what it holds): the new
 * contents fade in where the old ones were.
 */
export function FadeSwap({
  swapKey,
  children,
  ...props
}: Omit<HTMLAttributes<HTMLSpanElement>, "children"> & {
  swapKey: unknown;
  children: ReactNode;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  useSwapFade(ref, swapKey);
  return (
    <span ref={ref} {...props}>
      {children}
    </span>
  );
}
