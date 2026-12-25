/**
 * Calls `look` now and whenever `box` changes its size, because what loads later may push things
 * out of sight again, until the reader moves the page. Returns what ends it.
 */
export function untilMoved(box: Element, look: () => void): () => void {
  const observer = new ResizeObserver(look);
  observer.observe(box);
  const moves = ["wheel", "touchmove", "pointerdown", "keydown"] as const;
  const stop = () => {
    observer.disconnect();
    for (const move of moves) window.removeEventListener(move, stop);
  };
  for (const move of moves) window.addEventListener(move, stop, { passive: true });
  return stop;
}
