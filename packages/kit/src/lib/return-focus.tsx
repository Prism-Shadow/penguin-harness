import * as React from "react"

type Origin = React.RefObject<HTMLElement | null>

/** What had the focus before each window and each menu. */
const origins = new WeakMap<Element, Origin>()

/**
 * Where a dialog, sheet or drawer leaves the focus as it closes: with what had it before. Base UI
 * notes that once the window is on the page, and by then a field with `autoFocus` has the focus, so
 * it would go back to a field that has left together with the window.
 *
 * `finalFocus` is the popup's; `note` stands in it.
 */
function useReturnFocus(popup: React.RefObject<HTMLElement | null>) {
  const before: Origin = React.useRef(null)
  const finalFocus = () => {
    // A menu's entry or another window's button that opened this one has left with it: then what
    // had the focus before that menu or window.
    let back = before.current
    while (back && (!back.isConnected || back.closest('[role="menu"]'))) {
      const gone = back.closest('[role="menu"], [role="dialog"], [role="alertdialog"]')
      back = (gone && origins.get(gone)?.current) ?? null
    }
    // What has taken the focus since keeps it; a menu or a question opened from this window is in
    // its portal.
    const portal = popup.current?.closest("[data-base-ui-portal]")
    const free = () => {
      const at = document.activeElement
      return !at?.isConnected || at === document.body || portal?.contains(at) === true
    }
    if (back === null) return free()
    // After the commit: in it, the next window's field may get the focus.
    queueMicrotask(() => {
      if (free()) back.focus({ preventScroll: true })
    })
    return false
  }
  return { finalFocus, note: <NoteFocus popup={popup} before={before} /> }
}

function NoteFocus({ popup, before }: { popup: React.RefObject<HTMLElement | null>; before: Origin }) {
  // Runs before React gives a field its `autoFocus`; a layout effect runs after.
  React.useInsertionEffect(() => {
    const at = document.activeElement
    before.current = at instanceof HTMLElement && at !== document.body ? at : null
  }, [before])
  React.useEffect(() => {
    if (popup.current) origins.set(popup.current, before)
  }, [popup, before])
  return null
}

export { origins, useReturnFocus }
