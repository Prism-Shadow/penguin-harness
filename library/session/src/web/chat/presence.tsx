/**
 * A block that is shown on a condition keeps its place while it leaves, so what is around it closes
 * up and doesn't jump. `useSwapFade` is for a box that stays while its contents change. Nothing
 * animates on load, and under reduced motion only the fades stay.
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

import {
  fadeIn,
  fadeOut,
  holdClip,
  prefersReducedMotion,
  timingOf,
} from "@prismshadow/penguin-kit";

function fade(el: HTMLElement, into: boolean): Animation | undefined {
  return into ? fadeIn(el) : fadeOut(el);
}

function resize(el: HTMLElement, into: boolean): Animation | undefined {
  if (prefersReducedMotion(el)) return undefined;
  const t = timingOf(el, into ? "spatial-default" : "spatial-fast");
  if (!t.duration) return undefined;
  const h = `${el.getBoundingClientRect().height}px`;
  const release = holdClip(el);
  const a = el.animate(
    { height: into ? ["0px", h] : [h, "0px"] },
    { ...t, fill: into ? "none" : "forwards" },
  );
  a.addEventListener("finish", release);
  a.addEventListener("cancel", release);
  return a;
}

/** Whether the element of `ref` is still mounted: while `open`, and until its exit has ended. */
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
 * Shows `children` while `show`; as it leaves, those it last had. With `height` it opens and closes
 * too, and the space around it belongs on `className`, to close up with it.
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

/** When `key` changes, the box's new contents fade in and the old ones are gone at once. */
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

/** A box whose contents fade in when `swapKey` changes. */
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
