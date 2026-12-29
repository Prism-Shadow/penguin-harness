import * as React from "react"

/**
 * The page's side of the sidebar's fold, as the Web App does it (its shell-fold.tsx). The press is
 * answered by the sidebar and its edge alone. In the next frame the page takes its final width, once, and
 * what it shows is carried there from where it stood, on the curve and the clock of that edge. A frame
 * of the fold then moves layers and lays out nothing of the page.
 */
export function usePageFold(open: boolean) {
  const page = React.useRef<HTMLDivElement>(null)
  const running = React.useRef<Animation[]>([])

  React.useLayoutEffect(() => {
    const box = page.current!
    // The bar and the page's box each have their room beside the sidebar (site-shell.tsx), by an attribute
    // of their own: one on the box around them would have everything in it styled anew.
    const parts = [...box.children] as HTMLElement[]
    const stand = () => {
      for (const part of parts) part.dataset.beside = open ? "sidebar" : "window"
    }
    if (parts[0].dataset.beside === undefined || matchMedia("(prefers-reduced-motion: reduce)").matches) return stand()
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        const from = still(box)
        for (const one of running.current) one.cancel()
        stand()
        const moves = moved(box, from)
        const edge = box.parentElement!.querySelector(":scope > .pk-app-shell-surface")?.getAnimations()[0]
        const timing = edge?.effect?.getTiming()
        // On a phone the sidebar lies over the page, and there is no edge to go with.
        if (!edge || !timing) return
        running.current = moves.map(({ el, x, y }) => {
          // Added to a place that the part has of its own. Without `add` it goes from another place, and
          // ends in the right one all the same: an animation that is over leaves the part's own style.
          const move = el.animate([{ translate: `${x}px ${y}px` }, { translate: "0 0" }], { duration: timing.duration, easing: timing.easing, composite: "add" })
          if (edge.startTime !== null) move.startTime = edge.startTime
          return move
        })
      })
    })
    return () => cancelAnimationFrame(frame)
  }, [open])

  return page
}

/** How deep a page is looked through for the parts that keep their width. */
const DEEP = 9

/** On screen, or so near its edge that the other width brings it there. */
const seen = (box: DOMRect) => box.bottom > -200 && box.top < innerHeight + 400 && box.width > 0

/** Every part in sight, with its box. */
function still(root: Element) {
  const boxes = new Map<Element, DOMRect>()
  const look = (el: Element, depth: number) => {
    for (const child of el.children) {
      const box = child.getBoundingClientRect()
      const none = box.width === 0 && box.height === 0
      if (!none && !seen(box)) continue
      if (!none) boxes.set(child, box)
      if (depth < DEEP && child instanceof HTMLElement) look(child, depth + 1)
    }
  }
  look(root, 0)
  return boxes
}

/** A box one can see: what it holds has to go with it. */
function drawn(el: Element) {
  const style = getComputedStyle(el)
  return style.backgroundColor !== "rgba(0, 0, 0, 0)" || style.borderTopWidth !== "0px" || style.boxShadow !== "none"
}

/**
 * The largest parts that kept their width or have a box of their own, and how far each has moved. Any
 * other that got another width is carried by its parts.
 */
function moved(root: Element, from: Map<Element, DOMRect>) {
  const moves: { el: Element; x: number; y: number }[] = []
  const look = (el: Element) => {
    for (const child of el.children) {
      const was = from.get(child)
      const box = child.getBoundingClientRect()
      const none = box.width === 0 && box.height === 0
      if (!was && !none) continue
      const inside = child instanceof HTMLElement && [...child.children].some((c) => from.has(c) || getComputedStyle(c).display === "contents")
      if (was && !none && (Math.abs(was.width - box.width) < 1 || !inside || drawn(child))) {
        const [x, y] = [was.left - box.left, was.top - box.top]
        if (Math.abs(x) >= 1 || Math.abs(y) >= 1) moves.push({ el: child, x, y })
      } else look(child)
    }
  }
  // The bar and the scroller keep their own box; what is in them has moved.
  for (const box of root.children) look(box)
  return moves
}
