// Whoever measures hears of a size after layout and before paint, a new element's first size included.
// A document without a layout (a test's) has no observer: there each is measured once, as it comes.

/** Calls `measure` when one of `els` changes size. Returns the way to stop. */
export function onSize(els: Iterable<Element>, measure: (entries?: ResizeObserverEntry[]) => void): () => void {
  if (typeof ResizeObserver === "undefined") {
    measure()
    return () => {}
  }
  const observer = new ResizeObserver((entries) => measure(entries))
  for (const el of els) observer.observe(el)
  return () => observer.disconnect()
}

/**
 * Calls `measure` in the frame after `box` or something that stands in it (in a form in it, too)
 * changes size, comes or goes. Returns the way to stop.
 */
export function onContentSize(box: HTMLElement, measure: () => void): () => void {
  if (typeof ResizeObserver === "undefined") {
    measure()
    return () => {}
  }
  let frame = 0
  const schedule = () => {
    frame ||= requestAnimationFrame(() => {
      frame = 0
      measure()
    })
  }
  const sizes = new ResizeObserver(schedule)
  const parts = new MutationObserver(() => {
    watch()
    schedule()
  })
  const watch = () => {
    for (const el of [box, ...box.querySelectorAll(":scope > *, :scope > form > *")]) sizes.observe(el)
  }
  watch()
  for (const el of [box, ...box.querySelectorAll(":scope > form")]) parts.observe(el, { childList: true })
  return () => {
    cancelAnimationFrame(frame)
    sizes.disconnect()
    parts.disconnect()
  }
}

/**
 * One observer for every element of a kind. `look` gets those that changed size all together, so that
 * it can read them all before it writes: one by one, each write would have the browser lay the page out
 * again for the next one. With `fonts` it also gets all of them once a font has arrived.
 */
export function sizeWatch(look: (els: HTMLElement[]) => void, fonts = false) {
  const watched = new Map<Element, number>()
  let observer: ResizeObserver | undefined
  /** Observers are called in the order they were made. */
  const start = () => {
    if (observer || typeof ResizeObserver === "undefined") return
    observer = new ResizeObserver((entries) => look(entries.map(({ target }) => target as HTMLElement)))
    if (fonts) document.fonts?.addEventListener("loadingdone", () => look([...watched.keys()] as HTMLElement[]))
  }
  return {
    start,
    /** Watches `el` until the returned function is called. */
    watch(el: HTMLElement): () => void {
      start()
      if (!observer) look([el])
      else if (!watched.has(el)) observer.observe(el)
      watched.set(el, (watched.get(el) ?? 0) + 1)
      return () => {
        const rest = watched.get(el)! - 1
        if (rest) return void watched.set(el, rest)
        watched.delete(el)
        observer?.unobserve(el)
      }
    },
    /** Has it looked at again before the next paint. */
    again(el: Element) {
      if (!observer || !watched.has(el)) return
      observer.unobserve(el)
      observer.observe(el)
    },
  }
}
