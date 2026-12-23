/**
 * Rows that wait to be drawn: a few per frame, first come first, across every list on the page.
 * A list that opens draws at once what can be seen and hands the rest over here, so no frame pays
 * for all of it. The caller keeps the row's place until its turn.
 */

/** How many waiting rows a frame draws. */
const PER_FRAME = 4;

const waiting = new Set<() => void>();
let frame = 0;

function drawSome() {
  frame = 0;
  let left = PER_FRAME;
  for (const draw of waiting) {
    if (left-- === 0) break;
    waiting.delete(draw);
    draw();
  }
  if (waiting.size > 0) frame = requestAnimationFrame(drawSome);
}

/** Calls `draw` when its turn comes; the result takes it off the list. */
export function drawLater(draw: () => void): () => void {
  waiting.add(draw);
  if (frame === 0) frame = requestAnimationFrame(drawSome);
  return () => {
    waiting.delete(draw);
  };
}
