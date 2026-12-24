/**
 * Who moved the transcript's view up: the reader, or the layout.
 *
 * Content that stands shorter for a moment (a code block redrawn in its colours, a picture
 * swapped) makes the browser clamp the view to it. When the block is whole again inside the same
 * layout pass, the page is told nothing but one scroll event, by then far above the bottom and
 * with no resize, which looks exactly like a reader scrolling up. So the event is not judged
 * alone: the layout moved the view when the content changed within the last few frames and the
 * reader was touching nothing. A move without such a change is the reader's, also with no press
 * the page can see (a screen reader, the browser's own find).
 *
 * The wheel and touch are not asked for here: they end following by themselves, before the view
 * moves (stream-follow.ts).
 */
import { useEffect, useLayoutEffect, useState } from "react";
import type { RefObject } from "react";

/** The scroll event of a clamp comes a frame after the change; one more for a late layout pass. */
const FRAMES = 3;
/** How long after a key or a released press the view may still be moving because of it, ms. */
const PRESS_TAIL_MS = 1000;

export interface ScrollCause {
  /** The content was drawn anew or changed its size. */
  contentChanged(): void;
  /** Whether a view found further up than it was left was moved by the layout. */
  byLayout(): boolean;
}

/**
 * Watches the content of `scroller` for changes and the page for the reader's presses. While the
 * find bar searches the content (`searched`), every move is the reader's: a hit in an older window
 * is jumped to once that has loaded, long after the press that asked for it.
 */
export function useScrollCause(
  scroller: RefObject<HTMLElement | null>,
  searched: boolean,
): ScrollCause {
  const [state] = useState(createScrollCause);
  useLayoutEffect(() => state.search(searched), [state, searched]);
  useEffect(() => {
    const el = scroller.current;
    if (el === null) return;
    const redrawn = new MutationObserver(state.contentChanged);
    redrawn.observe(el, { childList: true, characterData: true, subtree: true });
    const stopListening = state.listen(el.ownerDocument);
    return () => {
      redrawn.disconnect();
      stopListening();
    };
  }, [scroller, state]);
  return state;
}

function createScrollCause(): ScrollCause & {
  search(on: boolean): void;
  listen(doc: Document): () => void;
} {
  let framesLeft = 0;
  let frame: number | null = null;
  let searched = false;
  let held = false;
  let pressedAt = -Infinity;

  const nextFrame = () => {
    framesLeft -= 1;
    frame = framesLeft > 0 ? requestAnimationFrame(nextFrame) : null;
  };
  const press = () => (pressedAt = performance.now());
  const down = () => {
    held = true;
    press();
  };
  const up = () => {
    if (held) press();
    held = false;
  };
  // A scrollbar takes the press and never reports its release: the next move without a button does.
  const move = (e: PointerEvent) => {
    if (held && e.buttons === 0) up();
  };
  const key = (e: KeyboardEvent) => {
    // Typing in the composer moves nothing here.
    if (e.target instanceof HTMLElement && e.target.closest("textarea, [contenteditable]")) return;
    press();
  };

  return {
    contentChanged() {
      framesLeft = FRAMES;
      frame ??= requestAnimationFrame(nextFrame);
    },
    search(on) {
      searched = on;
    },
    byLayout: () =>
      framesLeft > 0 && !searched && !held && performance.now() - pressedAt > PRESS_TAIL_MS,
    listen(doc) {
      const options = { capture: true, passive: true };
      doc.addEventListener("pointerdown", down, options);
      doc.addEventListener("pointerup", up, options);
      doc.addEventListener("pointercancel", up, options);
      doc.addEventListener("pointermove", move, options);
      doc.addEventListener("keydown", key, options);
      return () => {
        if (frame !== null) cancelAnimationFrame(frame);
        frame = null;
        framesLeft = 0;
        doc.removeEventListener("pointerdown", down, options);
        doc.removeEventListener("pointerup", up, options);
        doc.removeEventListener("pointercancel", up, options);
        doc.removeEventListener("pointermove", move, options);
        doc.removeEventListener("keydown", key, options);
      };
    },
  };
}
