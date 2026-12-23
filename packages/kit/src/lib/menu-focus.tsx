import * as React from "react"
import { isApplePlatform } from "./hotkey"

const IN_MENU = '[role="menu"]'
const CLOSING_MENU = `${IN_MENU}:not([data-open])`
/** What Base UI lays over the page behind an open menu. */
const BACKDROP = '[role="presentation"][data-base-ui-inert]'

/**
 * A menu's popup. As the menu starts to close, the focus goes back to where it last was outside:
 * to what had it before, or to where an entry has put it. Base UI waits until the menu has faded
 * out, and what a person types until then goes nowhere.
 *
 * `fromKey`: a key opened it, so it stands on its first entry. Base UI does that only for the keys
 * of a menu's own button.
 */
function MenuPopup({
  open,
  back,
  fromKey,
  onFocus,
  ...props
}: React.ComponentProps<"div"> & {
  open: boolean
  back: React.RefObject<HTMLElement | null>
  fromKey: () => boolean
}) {
  const stepped = React.useRef(false)
  React.useLayoutEffect(() => {
    stepped.current = false
    if (!open) {
      let closing = true
      // After the commit: in it, Base UI's list puts the focus on the entry that was pressed.
      queueMicrotask(() => {
        if (closing && document.activeElement?.closest(IN_MENU))
          back.current?.focus({ preventScroll: true })
      })
      return () => {
        closing = false
      }
    }
    const note = (at: Element | null) => {
      if (!(at instanceof HTMLElement) || at === document.body) return
      if (!at.closest(`${IN_MENU}, [data-base-ui-focus-guard]`)) back.current = at
    }
    note(document.activeElement)
    const focus = (event: FocusEvent) => note(event.target as Element)
    // The press beside the menu only closes it, and takes the focus from nobody. The menu closes on
    // `pointerdown`; a browser moves the focus on the `mousedown` that follows.
    const press = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" || !(event.target as Element).matches(BACKDROP)) return
      document.addEventListener("mousedown", (next) => next.preventDefault(), {
        capture: true,
        once: true,
      })
    }
    document.addEventListener("focusin", focus)
    document.addEventListener("pointerdown", press, true)
    return () => {
      document.removeEventListener("focusin", focus)
      document.removeEventListener("pointerdown", press, true)
    }
  }, [open, back])
  return (
    <div
      {...props}
      onFocus={(event) => {
        onFocus?.(event)
        if (stepped.current || event.target !== event.currentTarget || !fromKey()) return
        stepped.current = true
        event.target.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }))
      }}
    />
  )
}

// What a menu's Base UI popup takes for it. `toTrigger`: with nothing to go back to, the focus goes
// to the menu's button. A right-click menu has none, nor has a menu with an anchor of its own.
function useMenuFocus(toTrigger: boolean, fromKey: () => boolean) {
  const back = React.useRef<HTMLElement | null>(null)
  return {
    render: (props: React.ComponentProps<"div">, state: { open: boolean }) => (
      <MenuPopup {...props} open={state.open} back={back} fromKey={fromKey} />
    ),
    // As the popup leaves the page, for what the above did not reach: a menu that closes without a
    // motion takes the focus with it, onto the page itself. Another menu that opened while this one
    // faded keeps the focus it has.
    finalFocus: () => {
      const at = document.activeElement
      const lost = at === null || at === document.body || at.closest(CLOSING_MENU) !== null
      return lost && (back.current ?? toTrigger)
    },
    // A right-click on an open menu brings up no other.
    onContextMenu: (event: React.MouseEvent) => event.preventDefault(),
  }
}

// The press of a right-click takes the focus from nobody: a browser would move it from the message
// box to the row, and the menu that opens would then give it back to the row. A field keeps the
// press, as its own menu pastes where the caret lands.
function holdFocus(event: React.MouseEvent) {
  const secondary = event.button === 2 || (event.button === 0 && event.ctrlKey && isApplePlatform())
  if (!secondary || (event.target as Element).closest("input, textarea, [contenteditable]")) return
  event.preventDefault()
}

export { holdFocus, useMenuFocus }
