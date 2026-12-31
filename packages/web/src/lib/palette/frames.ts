/**
 * Work spread over frames, so no single one carries a whole update: the palette's field answers a
 * key in the frame it is pressed in, and the list under it follows a few rows a frame.
 *
 * A page that is not being drawn (its window hidden or minimized) has no frames; a timer then
 * runs the work, so nothing waits for the window to come back. The frame of a page on screen may
 * be long in coming on a busy machine: it is waited for, or what has to be seen first would not be.
 */
const NO_FRAME_MS = 100;
const LATE_FRAME_MS = 1000;

/** Runs `fn` once the frame being made now is drawn. Returns the way to call it off. */
export function afterPaint(fn: () => void): () => void {
  let drawn: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    cancelAnimationFrame(frame);
    clearTimeout(drawn);
    clearTimeout(late);
  };
  const run = () => {
    stop();
    fn();
  };
  const frame = requestAnimationFrame(() => {
    drawn = setTimeout(run, 0);
  });
  const late = setTimeout(run, document.visibilityState === "hidden" ? NO_FRAME_MS : LATE_FRAME_MS);
  return stop;
}
