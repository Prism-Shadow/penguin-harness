import * as React from "react"

/**
 * Where a dialog or sheet leaves the focus as it closes: with what had it before. Base UI notes
 * that once the window is on the page, and by then a field with `autoFocus` has the focus, so it
 * would go back to a field that has left together with the window.
 *
 * `finalFocus` is the popup's; `note` stands last in it, after every field.
 */
function useReturnFocus(popup: React.RefObject<HTMLElement | null>) {
  const before = React.useRef<HTMLElement | null>(null)
  const finalFocus = () => {
    const at = document.activeElement
    // What has taken the focus since keeps it. A menu or a question opened from the window is in
    // the window's own portal.
    const portal = popup.current?.closest("[data-base-ui-portal]")
    if (portal && at && at !== document.body && !portal.contains(at)) return false
    return before.current?.isConnected ? before.current : true
  }
  return { finalFocus, note: <NoteFocus before={before} /> }
}

function NoteFocus({ before }: { before: React.RefObject<HTMLElement | null> }) {
  const had = React.useRef<Element | null>(null)
  // Runs before React gives a field its `autoFocus`; a layout effect runs after.
  React.useInsertionEffect(() => {
    had.current = document.activeElement
  }, [])
  React.useLayoutEffect(() => {
    const taken = document.activeElement !== had.current
    const known = had.current instanceof HTMLElement && had.current !== document.body
    before.current = taken && known ? (had.current as HTMLElement) : null
  }, [before])
  return null
}

export { useReturnFocus }
