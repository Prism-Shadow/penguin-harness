import * as React from "react"
import type { Menu } from "@base-ui/react/menu"
import { isApplePlatform } from "./hotkey"
import { entryOf } from "./menu-hotkey"
import { useMenuLeft } from "./page-overlays"
import { dropHeldKey, fadesOut, giveFocus, mouseInHand, origins, standOf, type Stand } from "./return-focus"

type Place = Menu.Popup.Props["finalFocus"]

const IN_MENU = '[role="menu"]'
const OPEN_MENU = `${IN_MENU}[data-open]`
/** What Base UI lays over the page behind an open menu. */
const BACKDROP = '[role="presentation"][data-base-ui-inert]'

/**
 * A menu's popup. As the menu starts to close, the focus goes back to where it last was outside:
 * to what had it before, or to where an entry has put it. Base UI waits until the menu has faded
 * out, and what a person types until then goes nowhere.
 *
 * From the moment a menu is open the keys are its own, though it has the focus only a frame later,
 * more on a busy machine: until then the message box would get the letter. A key held since before it
 * opened, such as the one that opened it, is nobody's: the next press is the first that counts.
 *
 * An entry that deletes takes no key that was pressed before the menu was drawn, whoever has the focus
 * by the time the key arrives: nobody had seen what it would do.
 *
 * `fromKey`: a key opened it, so it stands on its first entry. Base UI does that only for the keys
 * of a menu's own button.
 */
function MenuPopup({
  open,
  back,
  fromKey,
  onFocus,
  id,
  ...props
}: React.ComponentProps<"div"> & {
  open: boolean
  back: React.RefObject<Stand | null>
  fromKey: () => boolean
}) {
  const stepped = React.useRef(false)
  const pressed = React.useRef(false)
  const stand = React.useRef<Stand | null>(null)
  React.useLayoutEffect(() => {
    const popup = id === undefined ? null : document.getElementById(id)
    if (popup) origins.set(popup, () => stand.current)
    stepped.current = false
    pressed.current = false
    if (!open) {
      dropHeldKey()
      fadesOut(popup)
      let closing = true
      // After the commit: in it, Base UI's list puts the focus on the entry that was pressed.
      queueMicrotask(() => {
        if (closing && back.current && document.activeElement?.closest(IN_MENU)) giveFocus(back.current)
      })
      return () => {
        closing = false
      }
    }
    const note = (at: Element | null) => {
      if (!(at instanceof HTMLElement) || at === document.body) return
      if (at.closest(`${IN_MENU}, [data-base-ui-focus-guard]`)) return
      back.current = stand.current = standOf(document.activeElement)
    }
    // A second menu's is the entry it opened from.
    stand.current = standOf(document.activeElement)
    note(document.activeElement)
    const from = document.activeElement
    const focus = (event: FocusEvent) => note(event.target as Element)
    let drawnAt = Infinity
    const drawn = requestAnimationFrame((now) => (drawnAt = now))
    const early = (event: KeyboardEvent) => {
      const { key, code, shiftKey } = event
      if (!event.repeat) pressed.current = true
      else if (!pressed.current) {
        event.preventDefault()
        event.stopPropagation()
        return
      }
      const menu = id === undefined ? null : document.getElementById(id)
      const at = event.target as Element
      const isBlind = event.timeStamp < drawnAt && !event.metaKey && !event.ctrlKey && !event.altKey
      if (isBlind && menu && entryOf(menu, event)?.dataset.variant === "destructive") {
        event.preventDefault()
        event.stopPropagation()
        return
      }
      // The focus has gone somewhere since: into this menu, or where something has put it.
      if (at.closest(OPEN_MENU) || !(at === from || at === document.body || at.closest(IN_MENU))) return
      // 229 is the first letter of a word that is about to be composed: the input method has it.
      if (!menu || event.isComposing || event.keyCode === 229) return
      if (event.metaKey || event.ctrlKey || event.altKey || key === "Shift") return
      event.preventDefault()
      event.stopPropagation()
      // The rest of a held key, such as the one that opened the menu, runs nothing in it.
      if (event.repeat) return
      menu.focus({ preventScroll: true })
      menu.dispatchEvent(
        new KeyboardEvent("keydown", { key, code, shiftKey, bubbles: true, cancelable: true })
      )
    }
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
    document.addEventListener("keydown", early, true)
    return () => {
      cancelAnimationFrame(drawn)
      document.removeEventListener("focusin", focus)
      document.removeEventListener("pointerdown", press, true)
      document.removeEventListener("keydown", early, true)
    }
  }, [open, back, id])
  // A lower window (a phone turned on its side) leaves a long menu less room, and it scrolls: the
  // entry the keyboard stands on stays in sight.
  React.useEffect(() => {
    const menu = open && id !== undefined ? document.getElementById(id) : null
    if (!menu || typeof ResizeObserver === "undefined") return
    const size = new ResizeObserver(() => {
      const at = document.activeElement
      if (at !== menu && menu.contains(at)) at!.scrollIntoView({ block: "nearest" })
    })
    size.observe(menu)
    return () => size.disconnect()
  }, [open, id])
  return (
    <div
      {...props}
      id={id}
      onFocus={(event) => {
        onFocus?.(event)
        if (stepped.current || event.target !== event.currentTarget || !fromKey()) return
        stepped.current = true
        event.target.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }))
        // That was no press of a person's.
        pressed.current = false
      }}
    />
  )
}

// What a menu's Base UI popup takes for it. `toTrigger`: with nothing to go back to, the focus goes
// to the menu's button, unless the mouse opened it. A right-click menu has none, nor has a menu with
// an anchor of its own. `own`: the menu's own `finalFocus`; where it names no place, this rule holds.
function useMenuFocus(
  toTrigger: boolean,
  fromKey: () => boolean,
  own: Place
): Pick<Menu.Popup.Props, "render" | "finalFocus" | "onContextMenu"> {
  const back = React.useRef<Stand | null>(null)
  const isPageLeft = useMenuLeft()
  // As the popup leaves the page, for what `MenuPopup` did not reach: a menu that closes without a
  // motion takes the focus with it, onto the page itself. Another menu that opened while this one
  // faded keeps the focus it has.
  const finalFocus: Place = (by) => {
    // The page that comes has the focus.
    if (isPageLeft()) return false
    const named = typeof own === "function" ? own(by) : typeof own === "object" ? own?.current : own
    if (named === false || named instanceof HTMLElement) return named
    const lost = () => {
      const at = document.activeElement
      return !at?.isConnected || at === document.body || !!(at.closest(IN_MENU) && !at.closest(OPEN_MENU))
    }
    const to = back.current
    if (to === null) return toTrigger && !mouseInHand() && lost()
    // After the commit: in it, the field of a window that an entry opens may get the focus.
    queueMicrotask(() => {
      if (lost()) giveFocus(to)
    })
    return false
  }
  return {
    render: (props: React.ComponentProps<"div">, state: { open: boolean }) => (
      <MenuPopup {...props} open={state.open} back={back} fromKey={fromKey} />
    ),
    finalFocus,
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
