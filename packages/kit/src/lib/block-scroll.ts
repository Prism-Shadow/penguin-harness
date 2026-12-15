import * as React from "react"

/**
 * Marks a dialog or alert whose content itself scrolls (it has no DialogBody and is taller than its
 * cap) with `data-scrolling`, so its header, footer and close button stay on screen while the rest
 * scrolls between them. An overflow of a pixel or less (rounding) does not count, and the CSS
 * draws no content-level hint over a footer, so the two never disagree.
 */
export function useBlockScroll(popup: HTMLDivElement | null) {
  React.useEffect(() => {
    if (!popup || typeof ResizeObserver === "undefined") return
    const measure = () => {
      const overflowY = getComputedStyle(popup).overflowY
      const scrolls =
        (overflowY === "auto" || overflowY === "scroll") && popup.scrollHeight > popup.clientHeight + 1
      if (scrolls) popup.setAttribute("data-scrolling", "")
      else popup.removeAttribute("data-scrolling")
    }
    const resize = new ResizeObserver(measure)
    const watch = () => {
      resize.observe(popup)
      for (const child of Array.from(popup.children)) {
        resize.observe(child)
        // A form between the content and its parts: its children change the height too.
        if (child.tagName === "FORM") for (const part of Array.from(child.children)) resize.observe(part)
      }
    }
    watch()
    measure()
    const mutation = new MutationObserver(() => {
      watch()
      measure()
    })
    mutation.observe(popup, { childList: true, subtree: true })
    return () => {
      resize.disconnect()
      mutation.disconnect()
      popup.removeAttribute("data-scrolling")
    }
  }, [popup])
}
