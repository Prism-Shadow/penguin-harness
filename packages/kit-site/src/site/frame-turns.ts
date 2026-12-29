import { pageScroller } from "./page-scroller"

/**
 * Starting a page in a frame takes longer than a frame of the screen has. So frames start one after the
 * other, the nearest first, and only while the page around them rests.
 */
const waiting = new Map<Element, () => void>()
let busy: Element | null = null
let timer = 0
let moved = 0
const REST = 160
/** A frame that never says it is ready gives its turn away. */
const LONGEST = 8000

const later = (ms: number) => {
  clearTimeout(timer)
  timer = window.setTimeout(next, ms)
}

function next() {
  if (busy || waiting.size === 0) return
  const rest = moved + REST - performance.now()
  if (rest > 0) return later(rest)
  const middle = innerHeight / 2
  const away = (el: Element) => {
    const box = el.getBoundingClientRect()
    return Math.abs(box.top + box.height / 2 - middle)
  }
  const [el] = [...waiting.keys()].sort((a, b) => away(a) - away(b))
  const start = waiting.get(el)!
  waiting.delete(el)
  busy = el
  start()
  timer = window.setTimeout(() => frameIsReady(el), LONGEST)
}

/** Calls `start` when it is this frame's turn, after it has come near the view. Returns how to stop waiting. */
export function waitForTurn(el: Element, start: () => void) {
  const page = pageScroller()
  const onScroll = () => {
    moved = performance.now()
  }
  page?.addEventListener("scroll", onScroll, { passive: true })
  const near = new IntersectionObserver(
    ([entry]) => {
      if (entry.isIntersecting) waiting.set(el, start)
      else waiting.delete(el)
      if (!busy) later(0)
    },
    { root: page, rootMargin: "600px 0px" }
  )
  near.observe(el)
  return () => {
    page?.removeEventListener("scroll", onScroll)
    near.disconnect()
    waiting.delete(el)
  }
}

/** The frame has drawn its page, or is gone: the next one may start. */
export function frameIsReady(el: Element) {
  if (busy !== el) return
  busy = null
  later(0)
}
