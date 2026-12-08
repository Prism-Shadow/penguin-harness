import * as React from "react"

/**
 * A ref for a container that may scroll: while its content overflows, the container is a tab
 * stop, so keyboard users can scroll it with the arrow keys (WCAG 2.1.1). A container that fits
 * stays out of the tab order. A caller's own `tabIndex` wins.
 */
export function useScrollFocusable<T extends HTMLElement>(tabIndex?: number) {
  const ref = React.useRef<T>(null)
  React.useEffect(() => {
    const el = ref.current
    if (!el || tabIndex !== undefined) return
    const update = () => {
      const over =
        el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1
      if (over) el.tabIndex = 0
      else el.removeAttribute("tabindex")
    }
    update()
    const resize = new ResizeObserver(update)
    resize.observe(el)
    for (const child of Array.from(el.children)) resize.observe(child)
    const mutation = new MutationObserver(() => {
      for (const child of Array.from(el.children)) resize.observe(child)
      update()
    })
    mutation.observe(el, { childList: true })
    return () => {
      resize.disconnect()
      mutation.disconnect()
    }
  }, [tabIndex])
  return ref
}
