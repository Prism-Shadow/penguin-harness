/**
 * For a drag of one's own on an element with `touch-none`, called at its `pointerdown`: until the finger
 * is up, its moves are the drag's, and the tap after it arrives. `useDrag` does this itself.
 */
export function keepTouch(el: HTMLElement, pointerId: number) {
  // Chrome otherwise coasts on from a quick drag, though nothing scrolls, and on Android, Windows and
  // Linux it takes the next tap for the one that stops the coast: the button pressed after does nothing.
  const over = new AbortController()
  const { signal } = over
  el.addEventListener("touchmove", (e) => e.cancelable && e.preventDefault(), { passive: false, signal })
  const end = (e: PointerEvent) => e.pointerId === pointerId && over.abort()
  for (const type of ["pointerup", "pointercancel"] as const)
    window.addEventListener(type, end, { capture: true, signal })
}
