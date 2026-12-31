/**
 * One reader of the scroll for the whole page: every subscriber is called at most once a frame,
 * after a scroll or a resize, and again on the next frame for as long as one of them asks to go
 * on. The page scrolls natively; nothing here ever moves it.
 */
type Reader = (now: number) => boolean | void;

const readers = new Set<Reader>();
let frame = 0;

function run(now: number) {
  frame = 0;
  let again = false;
  for (const read of readers) again = read(now) === true || again;
  if (again) wake();
}

function wake() {
  if (frame === 0) frame = window.requestAnimationFrame(run);
}

/** Calls `read` on the next frame and after every scroll; returning true asks for another frame. */
export function onScrollFrame(read: Reader): () => void {
  if (readers.size === 0) {
    window.addEventListener("scroll", wake, { passive: true });
    window.addEventListener("resize", wake);
  }
  readers.add(read);
  wake();
  return () => {
    readers.delete(read);
    if (readers.size > 0) return;
    window.removeEventListener("scroll", wake);
    window.removeEventListener("resize", wake);
    if (frame !== 0) window.cancelAnimationFrame(frame);
    frame = 0;
  };
}
