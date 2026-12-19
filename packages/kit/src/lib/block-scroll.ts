import * as React from "react"

/**
 * Marks a dialog or alert whose content itself scrolls (it has no DialogBody and is taller than its
 * cap) with `data-scrolling`, so its header, footer and close button stay on screen while the rest
 * scrolls between them. An overflow of a pixel or less (rounding) does not count, and the CSS
 * draws no content-level hint over a footer, so the two never disagree.
 */
export function useBlockScroll(): (node: HTMLDivElement | null) => void {
  const cleanupRef = React.useRef<(() => void) | null>(null)
  const nodeRef = React.useRef<HTMLDivElement | null>(null)
  React.useEffect(() => () => {
    cleanupRef.current?.()
    cleanupRef.current = null
    nodeRef.current = null
  }, [])
  return React.useCallback((popup: HTMLDivElement | null) => {
    if (popup === nodeRef.current) return
    cleanupRef.current?.()
    cleanupRef.current = null
    nodeRef.current = popup
    if (!popup || typeof ResizeObserver === "undefined") return
    let frame = 0
    const measure = () => {
      if (popup.hasAttribute("data-has-body")) {
        popup.removeAttribute("data-scrolling")
        return
      }
      const overflowY = getComputedStyle(popup).overflowY
      const scrolls =
        (overflowY === "auto" || overflowY === "scroll") && popup.scrollHeight > popup.clientHeight + 1
      if (scrolls) popup.setAttribute("data-scrolling", "")
      else popup.removeAttribute("data-scrolling")
    }
    const schedule = () => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        measure()
      })
    }
    const hasNativeRO = String(ResizeObserver).includes("[native code]")
    const resize = new ResizeObserver(hasNativeRO ? schedule : measure)
    const watch = () => {
      resize.observe(popup)
      for (const child of Array.from(popup.children)) {
        resize.observe(child)
        if (child.tagName === "FORM") for (const part of Array.from(child.children)) resize.observe(part)
      }
    }
    watch()
    if (!hasNativeRO) measure()
    const mutation = new MutationObserver(() => {
      watch()
      if (hasNativeRO) schedule()
      else measure()
    })
    mutation.observe(popup, { childList: true })
    for (const child of Array.from(popup.children)) {
      if (child.tagName === "FORM") mutation.observe(child, { childList: true })
    }
    cleanupRef.current = () => {
      if (frame) cancelAnimationFrame(frame)
      resize.disconnect()
      mutation.disconnect()
      popup.removeAttribute("data-scrolling")
    }
  }, [])
}
