import * as React from "react"

/** Which axes of an element overflow: `"x"`, `"y"`, `"x y"`, or `"none"`. */
function overflowAxes(el: HTMLElement) {
  const x = el.scrollWidth > el.clientWidth + 1
  const y = el.scrollHeight > el.clientHeight + 1
  return x && y ? "x y" : x ? "x" : y ? "y" : "none"
}

/**
 * Watches whether an element's content overflows it and calls `update` with the overflowing axes
 * whenever the element or one of its children changes size, or children come and go.
 */
function observeOverflow(el: HTMLElement, update: (axes: string) => void, deep = false) {
  const run = () => update(overflowAxes(el))
  run()
  if (typeof ResizeObserver === "undefined") return () => {}
  const resize = new ResizeObserver(run)
  resize.observe(el)
  for (const child of Array.from(el.children)) resize.observe(child)
  const mutation = new MutationObserver(() => {
    for (const child of Array.from(el.children)) resize.observe(child)
    run()
  })
  mutation.observe(el, { childList: true, subtree: deep, characterData: deep })
  return () => {
    resize.disconnect()
    mutation.disconnect()
  }
}

/**
 * Marks a scroller with `data-overflow`: the axes its content overflows on (`"x"`, `"y"`,
 * `"x y"`) or `"none"`. The `scroll-fade-*` utilities read it, so a fade goes away the moment the
 * content fits again (a zoom reset, a widened box), whatever the scroll timeline last showed.
 */
export function useScrollOverflow<T extends HTMLElement>() {
  const ref = React.useRef<T>(null)
  React.useEffect(() => {
    const el = ref.current
    if (!el) return
    const stop = observeOverflow(el, (axes) => el.setAttribute("data-overflow", axes))
    return () => {
      stop()
      el.removeAttribute("data-overflow")
    }
  }, [])
  return ref
}

/**
 * A ref for a container that may scroll: while its content overflows, the container is a tab
 * stop, so keyboard users can scroll it with the arrow keys (WCAG 2.1.1). A container that fits
 * stays out of the tab order. A caller's own `tabIndex` wins. Either way the container carries
 * `data-overflow` (see `useScrollOverflow`), so its scroll fades follow what it overflows.
 */
export function useScrollFocusable<T extends HTMLElement>(tabIndex?: number, getLabel?: (el: T) => string) {
  const ref = React.useRef<T>(null)
  React.useEffect(() => {
    const el = ref.current
    if (!el) return
    const manage = tabIndex === undefined
    const stop = observeOverflow(
      el,
      (axes) => {
        el.setAttribute("data-overflow", axes)
        if (!manage) return
        const over = axes !== "none"
        if (over) el.tabIndex = 0
        else el.removeAttribute("tabindex")
        if (getLabel) {
          if (over) {
            el.setAttribute("role", "group")
            el.setAttribute("aria-label", getLabel(el))
          } else {
            el.removeAttribute("role")
            el.removeAttribute("aria-label")
          }
        }
      },
      manage && !!getLabel
    )
    return () => {
      stop()
      el.removeAttribute("data-overflow")
      if (manage && getLabel) {
        el.removeAttribute("role")
        el.removeAttribute("aria-label")
      }
    }
  }, [tabIndex, getLabel])
  return ref
}
