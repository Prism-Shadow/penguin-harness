/**
 * Work spread over frames, so no single one carries a whole update: the palette's field answers a
 * key in the frame it is pressed in, and the list under it follows a few rows a frame.
 *
 * A page that is not being drawn (its window hidden or minimized) has no frames; a timer then
 * runs the work, so nothing waits for the window to come back.
 */
const NO_FRAME_MS = 100;

function once(start: (run: () => void) => () => void, fn: () => void): () => void {
  let live = true;
  const stop = () => {
    live = false;
    cancel();
    clearTimeout(late);
  };
  const run = () => {
    if (!live) return;
    stop();
    fn();
  };
  const cancel = start(run);
  const late = setTimeout(run, NO_FRAME_MS);
  return stop;
}

/** Runs `fn` in the next frame, before it is drawn. Returns the way to call it off. */
export function onNextFrame(fn: () => void): () => void {
  return once((run) => {
    const frame = requestAnimationFrame(run);
    return () => cancelAnimationFrame(frame);
  }, fn);
}

/** Runs `fn` once the frame being made now is drawn. Returns the way to call it off. */
export function afterPaint(fn: () => void): () => void {
  return once((run) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const frame = requestAnimationFrame(() => {
      timer = setTimeout(run, 0);
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, fn);
}
