/**
 * Rows that wait to be drawn: a few per frame, first come first. A list that opens draws at once
 * what can be seen and hands the rest over here, so no frame pays for all of it. The caller keeps
 * the row's place until its turn.
 *
 * A row about to come into view does not wait: as anything scrolls, the rows near the window are
 * drawn in that same frame, however many they are, so the reader never sees an empty place. A view
 * that goes along with its growing end moves without a scroll before it: `follow` watches that.
 */
import { flushSync } from "react-dom";

export interface DrawQueue {
  /**
   * Calls `draw` when its turn comes; the result takes it off the queue. `place` gives the box that
   * holds the row's place, for a row that has to be there as it scrolls into view.
   */
  later(draw: () => void, place?: () => Element | null): () => void;
  /** Leaves the frames of the next `ms` to what moves on screen, but for the rows near the window. */
  rest(ms: number): void;
  /** For the next `ms`: `scroller` stands at its end and goes along as what is in it grows. */
  follow(scroller: Element, ms: number): void;
}

/**
 * Draws `perFrame` rows a frame, then rests for `pause` ms: any change to a long conversation has a
 * price of its own, whatever its size, so a few larger ones cost less than many small ones.
 */
export function drawQueue(perFrame: number, pause = 0): DrawQueue {
  const waiting = new Map<() => void, (() => Element | null) | undefined>();
  let frame = 0;
  let timer = 0;
  let restUntil = 0;
  let near = 0;
  /** What scrolls, and where it stood when its rows were last drawn: null before its first frame. */
  let view: { scroller: EventTarget | null; top: number | null } = { scroller: null, top: null };
  let following: { scroller: Element; top: number; until: number } | null = null;

  function onScroll({ target }: Event) {
    if (target !== view.scroller) view = { scroller: target, top: null };
    if (near === 0) near = requestAnimationFrame(drawNear);
  }

  /**
   * The rows in the window, half a window around it, and as far as the view moves in two frames. A
   * view that goes along with its end needs no half window: how far it goes is known.
   */
  function drawNear() {
    near = 0;
    const ahead = comingUp();
    const top = view.scroller instanceof Element ? view.scroller.scrollTop : window.scrollY;
    const reach = (following ? 0 : innerHeight / 2) + 2 * Math.abs(top - (view.top ?? top));
    view.top = top;
    const due = [...waiting].filter(([, place]) => {
      const box = place?.()?.getBoundingClientRect();
      return box !== undefined && box.bottom > -reach && box.top < innerHeight + reach + ahead;
    });
    if (following && waiting.size > due.length) near = requestAnimationFrame(drawNear);
    if (due.length === 0) return;
    // In this frame: a render that React puts off would show one frame of empty places.
    flushSync(() => due.forEach(([draw]) => take(draw)));
  }

  /** How far the view goes in this frame, once its scroller has seen how much it has grown. */
  function comingUp() {
    if (!following) return 0;
    const { scroller, top, until } = following;
    const ahead = scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop;
    // Gone up, the reader has left the end.
    if (scroller.scrollTop < top - 1 || (ahead <= 1 && performance.now() > until)) following = null;
    else following.top = scroller.scrollTop;
    return following ? Math.max(0, ahead) : 0;
  }

  function take(draw: () => void) {
    waiting.delete(draw);
    draw();
  }

  function next() {
    if (waiting.size === 0) {
      document.removeEventListener("scroll", onScroll, true);
      return;
    }
    if (frame !== 0 || timer !== 0) return;
    const rest = restUntil - performance.now();
    if (rest <= 0) {
      frame = requestAnimationFrame(drawSome);
      return;
    }
    timer = window.setTimeout(() => {
      timer = 0;
      next();
    }, rest);
  }

  function drawSome() {
    frame = 0;
    [...waiting.keys()].slice(0, perFrame).forEach(take);
    restUntil = performance.now() + pause;
    next();
  }

  return {
    later(draw, place) {
      if (waiting.size === 0) {
        if (!following) view = { scroller: null, top: null };
        document.addEventListener("scroll", onScroll, { capture: true, passive: true });
      }
      waiting.set(draw, place);
      next();
      return () => {
        waiting.delete(draw);
      };
    },
    rest(ms) {
      restUntil = performance.now() + ms;
    },
    follow(scroller, ms) {
      view = { scroller, top: scroller.scrollTop };
      following = { scroller, top: scroller.scrollTop, until: performance.now() + ms };
      if (near === 0) near = requestAnimationFrame(drawNear);
    },
  };
}
