/**
 * Rows that wait to be drawn: a few per frame, first come first. A list that opens draws at once
 * what can be seen and hands the rest over here, so no frame pays for all of it. The caller keeps
 * the row's place until its turn.
 */

export interface DrawQueue {
  /** Calls `draw` when its turn comes; the result takes it off the queue. */
  later(draw: () => void): () => void;
  /**
   * Draws nothing for `ms`, while something on screen moves: those frames are for the motion. A
   * scroll ends the wait, since the reader may be on the way to the rows.
   */
  rest(ms: number): void;
}

/** Draws `perFrame` rows a frame, `scrolling` of them from the moment the reader scrolls. */
export function drawQueue(perFrame: number, scrolling = perFrame): DrawQueue {
  const waiting = new Set<() => void>();
  let frame = 0;
  let timer = 0;
  let restUntil = 0;
  let scrolled = false;

  function onScroll() {
    scrolled = true;
    restUntil = 0;
    clearTimeout(timer);
    timer = 0;
    next();
  }

  function next() {
    if (waiting.size === 0) {
      scrolled = false;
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
    let left = scrolled ? scrolling : perFrame;
    for (const draw of waiting) {
      if (left-- === 0) break;
      waiting.delete(draw);
      draw();
    }
    next();
  }

  return {
    later(draw) {
      if (waiting.size === 0) {
        document.addEventListener("scroll", onScroll, { capture: true, passive: true });
      }
      waiting.add(draw);
      next();
      return () => {
        waiting.delete(draw);
      };
    },
    rest(ms) {
      restUntil = performance.now() + ms;
    },
  };
}
