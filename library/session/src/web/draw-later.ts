/**
 * Rows that wait to be drawn: a few per frame, first come first. A list that opens draws at once
 * what can be seen and hands the rest over here, so no frame pays for all of it. The caller keeps
 * the row's place until its turn.
 *
 * A row about to come into view does not wait: as anything scrolls, and in every frame of a rest,
 * the rows near the window are drawn in that same frame, however many they are, so the reader never
 * sees an empty place. Nothing is guessed from what opens or how the page moves for it: a frame's
 * callbacks read where the rows stand in that frame.
 */
import { flushSync } from "react-dom";

export interface DrawQueue {
  /**
   * Calls `draw` when its turn comes; the result takes it off the queue. `place` gives the box that
   * holds the row's place, for a row that has to be there as it scrolls into view.
   */
  later(draw: () => void, place?: () => Element | null): () => void;
  /**
   * Leaves the frames of the next `ms` to what moves on screen, but for the rows that come into
   * view. `ahead` gives how far the view still goes down after a frame's callbacks.
   */
  rest(ms: number, ahead?: () => number): void;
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
  let scrolled = false;
  /** What scrolls, and where it stood when its rows were last drawn: null before its first frame. */
  let view: { scroller: EventTarget | null; top: number | null } = { scroller: null, top: null };
  /**
   * The rest, while its frames are watched: how far the view still goes, where the first row stood.
   * `along`: the view goes along to the end of what opens, so it comes past every row.
   */
  let resting: {
    until: number;
    ahead: () => number;
    first: number | undefined;
    along: boolean;
  } | null = null;

  function onScroll({ target }: Event) {
    if (target !== view.scroller) view = { scroller: target, top: null };
    scrolled = true;
    if (near === 0) near = requestAnimationFrame(drawNear);
  }

  /**
   * The rows in the window, and after a scroll half a window around it and as far as the view moves
   * in two frames: a view that is scrolled goes on before the next frame's callbacks. A view that
   * goes along to the end has no such surprise, each frame reads its way. It comes past every row,
   * so each frame also draws its share of those ahead, and none has to draw dozens as it speeds up.
   */
  function drawNear() {
    near = 0;
    const ahead = resting?.ahead() ?? 0;
    const top = view.scroller instanceof Element ? view.scroller.scrollTop : window.scrollY;
    if (resting) resting.along = (resting.along || ahead > 0) && top >= (view.top ?? top);
    const along = resting?.along ?? false;
    const speed = along ? 0 : Math.abs(top - (view.top ?? top));
    const reach = (scrolled && !along ? innerHeight / 2 : 0) + 2 * speed;
    view.top = top;
    scrolled = false;
    const boxes = [...waiting].map(
      ([draw, place]) => [draw, place?.()?.getBoundingClientRect()] as const,
    );
    const due = boxes.filter(
      ([, box]) => box && box.bottom > -reach && box.top < innerHeight + reach + ahead,
    );
    if (resting) {
      const first = boxes[0]?.[1]?.top;
      // Under load the last frames of what moves come after its time.
      const over = performance.now() > resting.until && ahead < 1 && first === resting.first;
      resting.first = first;
      if (over || boxes.length === due.length) resting = null;
      else near = requestAnimationFrame(drawNear);
    }
    if (along) {
      const share = boxes.filter((row) => !due.includes(row));
      due.push(...share.slice(0, Math.max(0, perFrame - due.length)));
    }
    if (due.length === 0) return;
    // In this frame: a render that React puts off would show one frame of empty places.
    flushSync(() => due.forEach(([draw]) => take(draw)));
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
        view = { scroller: null, top: null };
        document.addEventListener("scroll", onScroll, { capture: true, passive: true });
      }
      waiting.set(draw, place);
      next();
      return () => {
        waiting.delete(draw);
      };
    },
    rest(ms, ahead = () => 0) {
      const until = performance.now() + ms;
      restUntil = until;
      resting = { until, ahead, first: undefined, along: false };
      if (near === 0) near = requestAnimationFrame(drawNear);
    },
  };
}
