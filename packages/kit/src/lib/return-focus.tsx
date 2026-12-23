import * as React from "react"

// Plain comments in this file: a doc comment would go into the kit's declarations, which have a limit.

const IN_MENU = '[role="menu"]'
const POPUP = `${IN_MENU}, [role="dialog"], [role="alertdialog"]`
const LEAVING = `${IN_MENU}, [role="dialog"][data-closed], [role="alertdialog"][data-closed]`
const PORTAL = "[data-base-ui-portal]"

// Something that had the focus: itself and what it stands in, nearest first, and its window or menu.
interface Stand {
  path: HTMLElement[]
  popup: Element | null
}

// What had the focus before each window, menu and popover.
const origins = new WeakMap<Element, () => Stand | null>()

function standOf(at: Element | null | undefined): Stand | null {
  if (!(at instanceof HTMLElement) || at === document.body) return null
  const path = [at]
  const popup = at.closest(POPUP)
  // A menu leaves with its entry, and so does what it stands in.
  if (popup?.matches(IN_MENU)) return { path, popup }
  for (let up = at.parentElement; up && up !== document.body && !up.matches(PORTAL); up = up.parentElement)
    path.push(up)
  return { path, popup }
}

// Noted as the focus moves: a menu's entry leaves in the moment it opens a window, and nobody can
// ask it any more where it stood.
let last: Stand | null = null
if (typeof document !== "undefined")
  document.addEventListener(
    "focusin",
    (event) => {
      const now = standOf(event.target as Element)
      const popup = now?.popup
      // The first focus in a popup comes from what opened it. A popover notes nothing of its own.
      if (popup && popup !== last?.popup && !origins.has(popup)) {
        const from = openerOf(popup) ?? last
        origins.set(popup, () => from)
      }
      last = now
    },
    true
  )

/** The button that says it opens `popup`: Safari gives a pressed button no focus. */
const openerOf = (popup: Element) =>
  popup.id ? standOf(document.querySelector(`[aria-controls="${popup.id}"]`)) : null

/** What has the focus, or had it until it left the page. */
const present = () => standOf(document.activeElement) ?? (last?.path[0]?.isConnected ? null : last)

/** A place without a key of its own that holds the focus for something that has left it. */
let resting: HTMLElement | null = null

function focusOn(el: HTMLElement, place: boolean) {
  if (!el.isConnected || el.closest(LEAVING)) return false
  const rests = place && !el.hasAttribute("tabindex")
  if (rests) {
    el.tabIndex = -1
    el.style.outline = "none"
  }
  el.focus({ preventScroll: true })
  const has = document.activeElement === el
  if (rests) {
    const leave = () => {
      el.removeAttribute("tabindex")
      el.style.removeProperty("outline")
      if (resting === el) resting = null
    }
    if (has) el.addEventListener("blur", leave, { once: true })
    else leave()
  }
  if (has && place) resting = el
  return has
}

const KEY_EVENTS = ["keydown", "keypress", "keyup"] as const

// The key that closed a window, a menu or a field may still be held, and its press is still on the
// way: until it is let go it runs nothing where the focus goes. The button there would open the same
// menu again, the message box would send.
function dropHeldKey() {
  const heard = (event: KeyboardEvent) => {
    if (event.type === "keypress" || event.repeat) {
      event.preventDefault()
      event.stopImmediatePropagation()
      return
    }
    for (const type of KEY_EVENTS) window.removeEventListener(type, heard, true)
  }
  for (const type of KEY_EVENTS) window.addEventListener(type, heard, true)
}

// What has taken the focus since keeps it.
function taken(leaving?: Element | null) {
  const at = document.activeElement
  return at?.isConnected && at !== document.body && at !== resting && !leaving?.contains(at)
}

function back(from: Stand | null) {
  const tried = new Set<Stand>()
  for (let to = from; to && !tried.has(to); to = (to.popup && origins.get(to.popup)?.()) ?? null) {
    if (to.path.some((el, i) => focusOn(el, i > 0))) return
    tried.add(to)
  }
}

const nameOf = (el: Element) => el.getAttribute("aria-label") ?? el.textContent?.trim()

// The button that a field stood in for is drawn anew once the field has gone: the one of its name in
// its place. With the whole page gone there is none.
function backInPlace(from: Stand | null) {
  const [was] = from?.path ?? []
  if (taken() || !was) return
  const place = from!.path.find((el) => el.isConnected)
  if (!place || place.contains(document.querySelector("main"))) return
  const buttons = place === was ? [] : [...place.querySelectorAll<HTMLElement>(was.tagName)]
  const again = buttons.find((el) => nameOf(el) === nameOf(was))
  if (!again || !focusOn(again, false)) back(from)
}

/**
 * For a field that stands in the page, not in a window, and takes a button's place or opens beside
 * it: once the component that calls this has gone, the focus is on that button again.
 */
function useFieldReturnFocus() {
  const before = React.useRef<Stand | null>(null)
  // Runs before React gives the field its `autoFocus`.
  React.useInsertionEffect(() => {
    before.current = present()
  }, [])
  React.useLayoutEffect(
    () => () => {
      dropHeldKey()
      queueMicrotask(() => backInPlace(before.current))
    },
    []
  )
}

// Where a dialog, sheet or drawer leaves the focus: with what had it before, from the moment the
// window starts to close. Base UI waits until it has faded out, and what a person types until then
// goes nowhere. It also notes what had the focus once the window is on the page. By then a field
// with `autoFocus` has it, so it would go back to a field that has left together with the window.
//
// What had it may have left as well: a menu's entry, another window's button, a deleted row. Then
// it goes to what had it before that menu or window, or to the list the row stood in.
//
// `render` and `finalFocus` are the popup's.
function useReturnFocus(popup: React.RefObject<HTMLElement | null>) {
  const before = React.useRef<Stand | null>(null)
  const giveBack = React.useCallback(() => {
    const el = popup.current
    // A menu or a question opened from this window is in its portal.
    const portal = el?.closest(PORTAL)
    // After the commit: in it, the next window's field may get the focus.
    queueMicrotask(() => {
      // Asked also when a window's trigger is drawn anew while the window stays open.
      if (el?.isConnected && !el.hasAttribute("data-closed")) return
      if (!taken(portal)) back(before.current)
    })
  }, [popup])
  return {
    render: (props: React.ComponentProps<"div">, state: { open: boolean }) => (
      <WindowPopup {...props} open={state.open} popup={popup} before={before} giveBack={giveBack} />
    ),
    // As the popup leaves the page, for what has left since the above.
    finalFocus: () => {
      giveBack()
      return false
    },
  }
}

function WindowPopup({
  open,
  popup,
  before,
  giveBack,
  ...props
}: React.ComponentProps<"div"> & {
  open: boolean
  popup: React.RefObject<HTMLElement | null>
  before: React.RefObject<Stand | null>
  giveBack: () => void
}) {
  // Runs before React gives a field its `autoFocus`; a layout effect runs after.
  React.useInsertionEffect(() => {
    before.current = present()
  }, [before])
  React.useLayoutEffect(() => {
    const el = popup.current
    if (!el) return
    before.current ??= openerOf(el)
    origins.set(el, () => before.current)
  }, [popup, before])
  React.useLayoutEffect(() => {
    if (open) return
    dropHeldKey()
    giveBack()
  }, [open, giveBack])
  return <div {...props} />
}

export {
  backInPlace,
  dropHeldKey,
  origins,
  present,
  standOf,
  useFieldReturnFocus,
  useReturnFocus,
  type Stand,
}
