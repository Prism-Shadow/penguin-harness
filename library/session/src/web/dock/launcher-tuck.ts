/**
 * When the launcher ball makes room for the text on a phone (specs/06 手机上的浮动球): it is
 * tucked half out at the screen's edge while the reader scrolls the conversation under it, and
 * comes back once the scrolling stops.
 *
 * Only the reader's own scrolling counts: one that follows a gesture of theirs, and what it
 * carries on to after they let go. The view also scrolls by itself, to its end when it opens and
 * after a reply that streams in; that starts nothing, and it does not hold the ball out once the
 * reader's own movement has reached the end.
 */

/** The width below which the transcript keeps no gutter for the ball (the `sm` breakpoint). */
export const LAUNCHER_PHONE_QUERY = "(max-width: 639.98px)";
/** A scroll this soon after a gesture is the gesture's (ms). */
export const TUCK_GESTURE_MS = 150;
/** The scrolling has stopped once nothing moved for this long (ms). */
export const TUCK_REST_MS = 300;

/** The keys that scroll a conversation. */
const SCROLL_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "]);

export interface LauncherTuck {
  readonly tucked: boolean;
  /** The reader moved a finger or the wheel, or pressed a key that scrolls. */
  gesture(): void;
  /** The conversation scrolled up or down; `atEnd`: to its end. */
  scrolled(atEnd: boolean): void;
  /** Brings the ball back at once. */
  release(): void;
  dispose(): void;
}

/** `held` says that the ball is in use and stays where it is; `onChange` moves it. */
export function createLauncherTuck({
  held,
  onChange,
}: {
  held: () => boolean;
  onChange: (tucked: boolean) => void;
}): LauncherTuck {
  let tucked = false;
  let gestureAt = -Infinity;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const set = (next: boolean) => {
    if (next === tucked) return;
    tucked = next;
    onChange(next);
  };
  const release = () => {
    clearTimeout(timer);
    set(false);
  };
  // A ball under a finger waits for it: moved away, it would miss the tap.
  const rested = () => {
    if (held()) timer = setTimeout(rested, TUCK_REST_MS);
    else release();
  };
  return {
    get tucked() {
      return tucked;
    },
    gesture: () => {
      gestureAt = performance.now();
    },
    scrolled: (atEnd) => {
      const byReader = performance.now() - gestureAt < TUCK_GESTURE_MS;
      if (held() || !(byReader || (tucked && !atEnd))) return;
      set(true);
      clearTimeout(timer);
      timer = setTimeout(rested, TUCK_REST_MS);
    },
    release,
    dispose: () => clearTimeout(timer),
  };
}

/** Follows the reader's scrolling inside `body`, the conversation's region; returns the way out. */
export function watchLauncherTuck(body: HTMLElement, tuck: LauncherTuck): () => void {
  const tops = new WeakMap<Element, number>();
  const onScroll = (event: Event) => {
    const scroller = event.target;
    if (!(scroller instanceof Element)) return;
    const before = tops.get(scroller);
    tops.set(scroller, scroller.scrollTop);
    // Unmoved: a table or a code block scrolling sideways.
    if (before === undefined ? scroller.scrollTop === 0 : before === scroller.scrollTop) return;
    tuck.scrolled(scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop <= 2);
  };
  const onKey = (event: KeyboardEvent) => {
    if (SCROLL_KEYS.has(event.key)) tuck.gesture();
  };
  const passive = { capture: true, passive: true };
  body.addEventListener("scroll", onScroll, passive);
  body.addEventListener("touchmove", tuck.gesture, passive);
  body.addEventListener("wheel", tuck.gesture, passive);
  body.addEventListener("keydown", onKey, true);
  return () => {
    body.removeEventListener("scroll", onScroll, true);
    body.removeEventListener("touchmove", tuck.gesture, true);
    body.removeEventListener("wheel", tuck.gesture, true);
    body.removeEventListener("keydown", onKey, true);
  };
}
