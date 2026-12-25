const overflowOf = (el: Element) => getComputedStyle(el).overflowY

/**
 * The scroller an element stands in: the nearest box with more in it than it shows, or the page
 * where the page has more. A box that only scrolls sideways computes to `auto` here too, so the
 * style alone doesn't tell. Null while nothing has more in it, and in a fixed box (a dialog), which
 * no page moves.
 */
function scrollerOf(el: Element): Element | null {
  const page = document.scrollingElement
  for (let at = el.parentElement; at && at !== page && at !== document.body; at = at.parentElement) {
    if (at.scrollHeight > at.clientHeight && /auto|scroll/.test(overflowOf(at))) return at
    if (getComputedStyle(at).position === "fixed") return null
  }
  const held = [document.documentElement, document.body].some((el) => /hidden|clip/.test(overflowOf(el)))
  return page && page.scrollHeight > page.clientHeight && !held ? page : null
}

/** Longer than any opening takes. */
const OPENING_MS = 1000

/**
 * Keeps what a press on `trigger` opens in view: where it ends below its scroller's lower edge, the
 * scroller goes along while it grows, at most until the head it belongs to (the row the trigger
 * stands in) is at the top. What can't be shown whole goes up by half the scroller at most: its
 * beginning is in view, and the row doesn't fly from under the pointer to the top. What fits moves
 * nothing, and the person's own scroll or press ends it.
 */
export function showOpened(trigger: HTMLElement) {
  requestAnimationFrame(() => {
    const panel = document.getElementById(trigger.getAttribute("aria-controls") ?? "")
    if (!panel || trigger.getAttribute("aria-expanded") !== "true" || typeof ResizeObserver === "undefined") return
    // What holds both begins with the head.
    let whole: Element | null = trigger
    while (whole && !whole.contains(panel)) whole = whole.parentElement
    if (!whole) return
    const from = whole
    let scroller: Element | null = null
    let gone = 0
    const size = new ResizeObserver(() => {
      if (trigger.getAttribute("aria-expanded") !== "true") return stop()
      // Asked while it grows: the box may only overflow by what opens.
      scroller ??= scrollerOf(from)
      if (!scroller) return
      // Asked at every growth: a list may arrive after the opening.
      const whole = panel.getBoundingClientRect().top - from.getBoundingClientRect().top + panel.scrollHeight
      const room = whole > scroller.clientHeight ? scroller.clientHeight / 2 - gone : Infinity
      const top = scroller === document.scrollingElement ? 0 : scroller.getBoundingClientRect().top + scroller.clientTop
      const below = panel.getBoundingClientRect().bottom - (top + scroller.clientHeight)
      const by = Math.min(below, from.getBoundingClientRect().top - top, room)
      if (by <= 0) return
      gone += by
      scroller.scrollBy({ top: by, behavior: "instant" })
    })
    const own = new AbortController()
    const stop = () => {
      own.abort()
      size.disconnect()
      clearTimeout(end)
    }
    const end = setTimeout(stop, OPENING_MS)
    for (const kind of ["wheel", "touchmove", "pointerdown", "keydown"])
      document.addEventListener(kind, stop, { capture: true, passive: true, signal: own.signal })
    size.observe(panel)
  })
}
