import * as React from "react"

/**
 * Makes a scroll box a tab stop while, and only while, its content overflows, so keyboard users can
 * scroll it with the arrow keys (WCAG 2.1.1, axe scrollable-region-focusable) without adding a stop
 * for every table or snippet that fits.
 */
export function useScrollFocusable<T extends HTMLElement>() {
  const ref = React.useRef<T>(null)
  React.useEffect(() => {
    const el = ref.current
    if (!el) return
    const update = () => {
      const overflows = el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1
      if (overflows) el.setAttribute("tabindex", "0")
      else el.removeAttribute("tabindex")
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    for (const child of el.children) ro.observe(child)
    return () => ro.disconnect()
  }, [])
  return ref
}
