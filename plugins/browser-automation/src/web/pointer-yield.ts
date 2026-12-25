/**
 * When the built-in browser's pages let the pointer through to the app under them.
 *
 * A page is another document laid over the dock: while the pointer is on it, the app hears
 * nothing. So a press in the app turns the pages transparent to the pointer until it is released,
 * and a drag that starts outside a page (a dock resize, a tab drag, a text selection) keeps
 * reaching the app while it crosses one.
 * That holds for a running app's row on its way to a conversation's dock too: it is dragged by the
 * pointer. Text or a link dragged from the app is the browser's own drag, which cancels the press as
 * it begins, so it can still be dropped into a page.
 */

/** Starts watching the window for `layer`, the element holding the pages; returns the stop. */
export function yieldPointerToApp(layer: HTMLElement): () => void {
  const release = () => {
    layer.style.pointerEvents = "";
  };
  // A press on what the app itself draws in the layer over a page (the operation bar, the shield)
  // is the layer's own: turning the layer transparent under it would send the release elsewhere,
  // and a button there would never hear its click.
  const press = (event: PointerEvent) => {
    if (event.button !== 0) return;
    if (event.target instanceof Node && layer.contains(event.target)) return;
    layer.style.pointerEvents = "none";
  };
  // A move with no button held: the press is over, though its ending never reached this window.
  const move = (event: PointerEvent) => {
    if (event.buttons === 0 && layer.style.pointerEvents !== "") release();
  };
  window.addEventListener("pointerdown", press, true);
  window.addEventListener("pointerup", release, true);
  window.addEventListener("pointercancel", release, true);
  window.addEventListener("pointermove", move, true);
  window.addEventListener("blur", release);
  return () => {
    window.removeEventListener("pointerdown", press, true);
    window.removeEventListener("pointerup", release, true);
    window.removeEventListener("pointercancel", release, true);
    window.removeEventListener("pointermove", move, true);
    window.removeEventListener("blur", release);
  };
}
