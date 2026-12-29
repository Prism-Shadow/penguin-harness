import type * as React from "react"

/**
 * Radix's menu-item `onSelect`: called when the item is activated by click, Enter or Space.
 * As in Radix, `event.preventDefault()` keeps the menu open.
 */
type MenuSelectHandler = (event: Event) => void

// On Base UI's items `onSelect` is the DOM's text-selection event, which never fires.
function selectToClick<E extends React.MouseEvent<HTMLDivElement>>(
  onSelect: MenuSelectHandler | undefined,
  onClick: ((event: E) => void) | undefined
): ((event: E) => void) | undefined {
  if (!onSelect) return onClick
  return (event) => {
    onClick?.(event)
    onSelect(event.nativeEvent)
    if (event.nativeEvent.defaultPrevented) {
      ;(event as E & { preventBaseUIHandler?: () => void }).preventBaseUIHandler?.()
    }
  }
}

export { selectToClick, type MenuSelectHandler }
