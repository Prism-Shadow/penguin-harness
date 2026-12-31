/**
 * An endless animation that nobody sees stands still: its line is scrolled away, or cut off.
 *
 * Each one that runs has the page drawn anew some 30 times a second, wherever it is. The mark on
 * its element pauses it (base.css), and only it: an element that also starts something that ends, a
 * page's way out for one, loses the mark at once and is looked at again.
 */
const MARK = "data-out-of-sight"

let observer: IntersectionObserver | null = null

/** Whether `el` itself, with its `::before` and `::after`, runs endless animations and no other. */
function runsForGood(el: Element): boolean {
  const own = el
    .getAnimations({ subtree: true })
    .filter((animation) => (animation.effect as KeyframeEffect | null)?.target === el)
  return own.length > 0 && own.every((animation) => animation.effect?.getTiming().iterations === Infinity)
}

/** After the layout of a frame, so asking for the animations costs no second one. */
function look(entries: IntersectionObserverEntry[]) {
  const forGood = entries.map(({ target }) => target.isConnected && runsForGood(target))
  entries.forEach(({ target, isIntersecting }, i) => {
    if (!forGood[i]) observer?.unobserve(target)
    target.toggleAttribute(MARK, forGood[i] && !isIntersecting)
  })
}

function onStart({ target }: AnimationEvent) {
  // The words under a passing light move against it: they stop and go with the band around them.
  // What a scroll moves starts again each time it passes, and never runs for good.
  if (!(target instanceof Element) || target.matches("[data-shimmer=text], [data-moved-by-scroll]")) return
  target.removeAttribute(MARK)
  observer?.unobserve(target)
  observer?.observe(target)
}

// Watches the whole page from now on.
export function restOutOfSight() {
  if (observer !== null || typeof IntersectionObserver === "undefined") return
  observer = new IntersectionObserver(look)
  document.addEventListener("animationstart", onStart, { capture: true, passive: true })
}
