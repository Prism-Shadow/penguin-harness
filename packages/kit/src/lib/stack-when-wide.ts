import * as React from "react"

const useIsomorphicLayoutEffect = typeof window === "undefined" ? React.useEffect : React.useLayoutEffect

/** The width an element takes on one row: its max-content width, whatever the current layout. */
function oneRowWidth(actions: HTMLElement) {
  const saved = actions.getAttribute("style")
  actions.style.setProperty("width", "max-content", "important")
  actions.style.setProperty("max-width", "none", "important")
  actions.style.setProperty("flex-wrap", "nowrap", "important")
  const width = actions.getBoundingClientRect().width
  if (saved === null) actions.removeAttribute("style")
  else actions.setAttribute("style", saved)
  return width
}

/**
 * Trailing actions beside a title (AlertAction, CardAction) may take at most half their container.
 * When their one-row width is more than that, the container gets `data-stacked` and its recipe moves
 * them to a row of their own under the text, instead of wrapping one action alone onto a second
 * line beside a squeezed title. The decision compares the actions' max-content width with half the
 * container's content width; neither depends on the current state, so it cannot oscillate.
 * With `title` (a selector for the title, a child of the container), they also stack when the title
 * would not sit on one line beside them (a leading icon's column counted), so no word wraps alone.
 */
function useStackWhenWide(ref: React.RefObject<HTMLElement | null>, { title }: { title?: string } = {}) {
  useIsomorphicLayoutEffect(() => {
    const actions = ref.current
    const container = actions?.parentElement
    if (!actions || !container || typeof ResizeObserver === "undefined") return
    const update = () => {
      if (actions.getClientRects().length === 0) return
      const style = getComputedStyle(container)
      const room = container.clientWidth - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight)
      const actionsWidth = oneRowWidth(actions)
      let stacked = actionsWidth > room / 2 + 0.5
      const titleEl = title ? container.querySelector<HTMLElement>(`:scope > ${title}`) : null
      if (!stacked && titleEl) {
        const gap = Number.parseFloat(style.columnGap) || 0
        const icon = container.querySelector(":scope > svg")
        const iconColumn = icon ? icon.getBoundingClientRect().width + gap : 0
        stacked = oneRowWidth(titleEl) + gap + actionsWidth > room - iconColumn + 0.5
      }
      if (stacked !== "stacked" in container.dataset) {
        if (stacked) container.dataset.stacked = ""
        else delete container.dataset.stacked
      }
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(container)
    observer.observe(actions)
    const titleEl = title ? container.querySelector(`:scope > ${title}`) : null
    if (titleEl) observer.observe(titleEl)
    const fonts = typeof document === "undefined" ? undefined : document.fonts
    fonts?.addEventListener?.("loadingdone", update)
    return () => {
      observer.disconnect()
      fonts?.removeEventListener?.("loadingdone", update)
      delete container.dataset.stacked
    }
  }, [ref, title])
}

export { useStackWhenWide }
