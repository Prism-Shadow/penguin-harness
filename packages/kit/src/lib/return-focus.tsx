import * as React from "react"
import type { Dialog } from "@base-ui/react/dialog"
import { firstLateControl } from "./focus"
import { useMenuLeft, usePageLeft } from "./page-overlays"

// Plain comments in this file: a doc comment would go into the kit's declarations, which have a limit.

const IN_MENU = '[role="menu"]'
const POPUP = `${IN_MENU}, [role="dialog"], [role="alertdialog"]`
const LEAVING = `${IN_MENU}, [role="dialog"][data-closed], [role="alertdialog"][data-closed]`
const PORTAL = "[data-base-ui-portal]"

const FIELD = 'input:not([type="checkbox"], [type="radio"]), textarea, [contenteditable]'
const MENU_BUTTON = '[aria-haspopup="menu"]'
const BUTTON = 'button, [role="button"]'
// What opens a menu or a window. Not a field with a list of its own: a press puts the caret there.
const OPENS = `${MENU_BUTTON}, button[aria-haspopup="dialog"]`
const WORKS = /^(Tab|Enter|Arrow|Home|End|Page|F10|ContextMenu)/

// Something that had the focus: itself and what it stands in, nearest first, and its window or menu.
// `pressed`: a button that the mouse pressed; in a window, a menu's button.
interface Stand {
  path: HTMLElement[]
  popup: Element | null
  pressed: boolean
}

let mouse = false
// What was used last, in the words Base UI has for a `finalFocus`: "keyboard", "mouse", "touch", "pen".
let used = ""
let isEscape = false

// What had the focus before each window, menu and popover.
const origins = new WeakMap<Element, () => Stand | null>()

function standOf(at: Element | null | undefined): Stand | null {
  if (!(at instanceof HTMLElement) || at === document.body) return null
  const path = [at]
  const popup = at.closest(POPUP)
  const pressed = mouse && at.matches(popup ? MENU_BUTTON : BUTTON)
  // A menu leaves with its entry, and so does what it stands in.
  if (popup?.matches(IN_MENU)) return { path, popup, pressed }
  for (let up = at.parentElement; up && up !== document.body && !up.matches(PORTAL); up = up.parentElement)
    path.push(up)
  return { path, popup, pressed }
}

// Whether the person has the mouse in hand: from a press of it, wherever, until a key works a control.
// A letter works none: it comes from someone who types on, whatever has the focus. In a menu no key
// says anything: the press that opened it counts.
function mouseInHand() {
  return mouse
}

if (typeof document !== "undefined") {
  let isMouse = false
  let isDown = false
  document.addEventListener(
    "pointerdown",
    ({ pointerType }) => {
      isMouse = pointerType === "mouse"
      isDown = mouse = true
      used = pointerType || "mouse"
      isEscape = false
    },
    true
  )
  const byKey = ({ target }: Event) => {
    if (!(target instanceof HTMLElement) || target.tabIndex < 0 || target.closest(`${IN_MENU}, ${FIELD}`))
      return
    isMouse = mouse = false
    // What it opens may take the button's place: then this is all that is known of it.
    if (last?.path[0] === target) last.pressed = false
  }
  document.addEventListener(
    "keydown",
    (event) => {
      used = "keyboard"
      isEscape = event.key === "Escape"
      if (WORKS.test(event.key)) byKey(event)
    },
    true
  )
  // A press that no pointer began is Space on a button, or a screen reader's.
  const press = (event: MouseEvent) => {
    if (!isDown || event.detail === 0) byKey(event)
    if (event.type === "click") isDown = false
  }
  document.addEventListener("mousedown", press, true)
  document.addEventListener("click", press, true)
  // Whoever is writing goes on writing after the menu or window: its button takes the focus from no field, nor
  // from the menu or popover that a second press closes.
  document.addEventListener(
    "mousedown",
    (event) => {
      const button = isMouse && (event.target as Element).closest?.(OPENS)
      const at = document.activeElement
      if (!button || !at) return
      const popup = at.closest(POPUP)
      const own = popup?.id && button.getAttribute("aria-controls") === popup.id
      if (own || at.matches(`${FIELD}, ${IN_MENU}, ${IN_MENU} *`)) event.preventDefault()
    },
    true
  )
}

// A button that the mouse pressed gives the focus up at once: Space would press it again, and in a
// menu the next letter run an entry. Nothing has the focus then, and Tab goes on from the button.
function giveFocus({ path: [el], pressed }: Stand) {
  el!.focus({ preventScroll: true })
  if (pressed && document.activeElement === el) el!.blur()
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
        // From a field it goes back to the field: whoever wrote there goes on writing.
        const writing = last && last.path[0] === event.relatedTarget && last.path[0]!.matches(FIELD)
        const from = writing ? last : (openerOf(popup) ?? last)
        origins.set(popup, () => from)
      }
      last = now
    },
    true
  )

/** The button that says it opens `popup`: Safari gives a pressed button no focus. */
const openerOf = (popup: Element) =>
  popup.id ? standOf(document.querySelector(`[aria-controls="${popup.id}"]`)) : null

/** What has the focus, or had it until it left the page or was disabled. */
function present() {
  const [was] = last?.path ?? []
  return standOf(document.activeElement) ?? (was?.isConnected && !was.matches(":disabled") ? null : last)
}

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

// What Escape has closed and is still fading out, and when it began. Escape pressed again meanwhile is meant
// for it: what stands behind it, a page of settings or a running answer, takes no Escape until it is gone.
const fading = new Map<Element, number>()
const FADES_AT_MOST = 1000
function fadesOut(popup: Element | null | undefined) {
  if (popup && isEscape) fading.set(popup, performance.now())
}
if (typeof window !== "undefined")
  window.addEventListener(
    "keydown",
    (event) => {
      if (event.key !== "Escape" || event.isComposing) return
      for (const [popup, since] of fading) {
        // A select's list stays on the page once it has been open, hidden.
        const isSeen = popup.isConnected && popup.hasAttribute("data-closed") && !popup.closest("[hidden]")
        if (!isSeen || performance.now() - since > FADES_AT_MOST) fading.delete(popup)
      }
      if (fading.size === 0) return
      event.preventDefault()
      event.stopImmediatePropagation()
    },
    true
  )

// What has taken the focus since keeps it.
function taken(leaving?: Element | null) {
  const at = document.activeElement
  return at?.isConnected && at !== document.body && at !== resting && !leaving?.contains(at)
}

function back(from: Stand | null) {
  const tried = new Set<Stand>()
  for (let to = from; to && !tried.has(to); to = (to.popup && origins.get(to.popup)?.()) ?? null) {
    // What had it is on a page that was left: the page on screen has it now.
    if (to.path[0]?.closest("[inert]")) return
    if (to.path.some((el, i) => focusOn(el, i > 0))) return to.pressed && giveFocus(to)
    tried.add(to)
  }
}

// The field that had the focus before the popover has it again. Without one its button has, unless the
// mouse was the last to press: Space would open the popover again.
function backFromPopover(popover: Element | null) {
  const from = popover && origins.get(popover)?.()?.path[0]
  if (from?.isConnected && !from.closest("[inert]") && from.matches(FIELD)) return from
  return !mouse
}

type FocusRule = Exclude<Dialog.Popup.Props["finalFocus"], boolean | React.RefObject<HTMLElement | null> | undefined>
type Goal = ReturnType<FocusRule>

const nameOf = (el: Element) => el.getAttribute("aria-label") ?? el.textContent?.trim()

// The button that a field stood in for is drawn anew once the field has gone: the one of its name in
// its place. With the whole page gone there is none.
function backInPlace(from: Stand | null) {
  const [was] = from?.path ?? []
  // A window takes the focus itself once what had it has gone, and again a frame later.
  const onWindow = () => !!from?.popup && document.activeElement === from.popup
  if (!was || (taken() && !onWindow())) return
  if (onWindow()) requestAnimationFrame(() => onWindow() && toPlace(from!, was))
  toPlace(from!, was)
}

function toPlace(from: Stand, was: HTMLElement) {
  const place = from.path.find((el) => el.isConnected)
  if (!place || place.contains(document.querySelector("main"))) return
  const buttons = place === was ? [] : [...place.querySelectorAll<HTMLElement>(was.tagName)]
  const again = buttons.find((el) => nameOf(el) === nameOf(was))
  // Opened by a key and closed with the mouse: the last press counts.
  const pressed = from.pressed || (mouse && was.matches(BUTTON))
  back({ ...from, pressed, path: again ? [again, ...from.path] : from.path })
}

// Pressed by the mouse, its button gets no focus, in a window either: Space would open the field again.
function beforeField(): Stand | null {
  const from = present()
  return from && { ...from, pressed: mouse && from.path[0]!.matches(BUTTON) }
}

/**
 * For a field that stands in the page, not in a window, and takes a button's place or opens beside
 * it: once the component that calls this has gone, the focus is on that button again.
 */
function useFieldReturnFocus() {
  const before = React.useRef<Stand | null>(null)
  // Runs before React gives the field its `autoFocus`.
  React.useInsertionEffect(() => {
    before.current = beforeField()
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
// `initial` is where the window's focus starts. It is there in the step that opens the window; Base UI
// waits a frame, and a letter typed by then lands in the message box.
//
// A window that goes with its page (page-overlays.tsx) gives the focus to nothing: the page that comes
// has it. Back with its page, it remembers what had the focus before it, and gives it back as it closes.
// One of no page, such as the question about unsaved words, gives nothing back to a page that was left.
//
// `late` is for a window that opens where the kit says: what arrives in it later has the focus then.
//
// `render` and `finalFocus` are the popup's.
function useReturnFocus(
  popup: React.RefObject<HTMLElement | null>,
  initial?: Dialog.Popup.Props["initialFocus"],
  late = false
) {
  const before = React.useRef<Stand | null>(null)
  const isPageLeft = usePageLeft()
  const giveBack = React.useCallback(() => {
    const el = popup.current
    // A menu or a question opened from this window is in its portal.
    const portal = el?.closest(PORTAL)
    // After the commit: in it, the next window's field may get the focus.
    queueMicrotask(() => {
      if (isPageLeft()) return
      // Asked also when a window's trigger is drawn anew while the window stays open.
      if (el?.isConnected && !el.hasAttribute("data-closed")) return
      if (!taken(portal)) back(before.current)
    })
  }, [popup, isPageLeft])
  return {
    render: (props: React.ComponentProps<"div">, state: { open: boolean }) => (
      <WindowPopup {...props} open={state.open} {...{ popup, before, giveBack, initial, late }} />
    ),
    // As the popup leaves the page, for what has left since the above.
    finalFocus: () => {
      giveBack()
      return false
    },
  }
}

// The same for what hangs on a control and holds the focus, but is no window and no menu: a popover, a
// select's list, a combobox. `goal` says where the focus goes: to an element, to what opened it (`true`),
// or to nothing. It is asked as the popup starts to close, and again only for one that left the page in
// one step. A control with a list is what a form goes on from, as a browser's own is; a popover goes back
// to whoever was writing (`backFromPopover`).
//
// What a press has given the focus to keeps it, and so does a window that an entry opened. A row deleted from
// here takes the control with it: then the list it stood in has the focus, as after a window.
function useCloseFocus(popup: React.RefObject<HTMLElement | null>, goal: FocusRule) {
  const control = React.useRef<Stand | null>(null)
  const isDone = React.useRef(false)
  const isPageLeft = useMenuLeft()
  const latest = React.useRef(goal)
  latest.current = goal
  const handOn = React.useCallback(() => {
    const el = popup.current
    if (!el || isPageLeft()) return
    const portal = el.closest(PORTAL)
    // After the commit: in it, the field of a window that an entry opens may get the focus.
    queueMicrotask(() => {
      if (isPageLeft() || (el.isConnected && !el.hasAttribute("data-closed"))) return
      const from = control.current
      const at = document.activeElement
      const isInside = !!portal?.contains(at)
      if (!isInside && taken()) return void (isDone.current = true)
      const to = latest.current(used as Parameters<FocusRule>[0])
      if (to instanceof HTMLElement) to.focus({ preventScroll: true })
      // Drawn anew since, or none: Base UI knows the button, and gives it the focus once the popup has gone.
      else if (to && !from?.path[0]?.isConnected) return
      else if (to) back({ ...from!, pressed: false })
      // Nobody gets it, and the popup keeps no key either. Tab goes on from its button.
      else if (isInside && from?.path[0]?.isConnected) giveFocus({ ...from, pressed: true })
      else if (isInside) (at as HTMLElement).blur()
      isDone.current = true
    })
  }, [popup, isPageLeft])
  const giveBack = React.useCallback(() => {
    const el = popup.current
    if (!el || isPageLeft()) return
    fadesOut(el)
    // A field outside with a list under it goes on taking the key that is held in it.
    if (el.closest(PORTAL)?.contains(document.activeElement)) dropHeldKey()
    handOn()
  }, [popup, isPageLeft, handOn])
  return {
    render: (props: React.ComponentProps<"div">, state: { open: boolean }) => (
      <ClosingPopup {...props} open={state.open} {...{ popup, control, isDone, giveBack, handOn }} />
    ),
    finalFocus: ((by) => {
      const to = !isDone.current && !taken(popup.current?.closest(PORTAL)) && latest.current(by)
      const from = control.current
      // A row deleted with this popup inside it still stands here, and Base UI gives the focus to a control
      // drawn anew in the next microtask: what has gone for good is known after both.
      if (to === true && from && !isPageLeft())
        queueMicrotask(() =>
          queueMicrotask(() => !from.path[0]!.isConnected && !taken() && back({ ...from, pressed: false }))
        )
      return to
    }) as FocusRule,
  }
}

function ClosingPopup({
  open,
  popup,
  control,
  isDone,
  giveBack,
  handOn,
  onFocus,
  onKeyDownCapture,
  ...props
}: React.ComponentProps<"div"> & {
  open: boolean
  popup: React.RefObject<HTMLElement | null>
  control: React.RefObject<Stand | null>
  isDone: React.RefObject<boolean>
  giveBack: () => void
  handOn: () => void
}) {
  const wasOpen = React.useRef(false)
  React.useLayoutEffect(() => {
    if (open === wasOpen.current) return
    wasOpen.current = open
    if (!open) return giveBack()
    isDone.current = false
    control.current = null
  }, [open, control, isDone, giveBack])
  // The control says that it is open, but no longer in the step that closes the popup; and the page may
  // draw it anew meanwhile. So it is asked for with each key.
  const find = () => {
    const button = open && popup.current && controlOf(popup.current)
    if (button) control.current = standOf(button)
  }
  return (
    <div
      {...props}
      onFocus={(event) => {
        find()
        // Base UI fetches the focus back into a popup that has lost it, a frame later: closing by then.
        if (!open) handOn()
        onFocus?.(event)
      }}
      onKeyDownCapture={(event) => {
        find()
        onKeyDownCapture?.(event)
      }}
    />
  )
}

/** What says it opens `popup`, or the list in it. */
const controlOf = (popup: Element) =>
  [...document.querySelectorAll("[aria-expanded=true][aria-controls]")].find((el) => {
    const opens = document.getElementById(el.getAttribute("aria-controls")!)
    return opens && popup.contains(opens) && !popup.contains(el)
  })

/** What a caller's `finalFocus` means: a place, or a rule that names one. */
function goalOf(own: Dialog.Popup.Props["finalFocus"], by: Parameters<FocusRule>[0]): Goal {
  if (typeof own === "function") return own(by)
  return (own instanceof Object ? own.current : own) ?? true
}

// A window whose content arrives after it has opened has the focus itself until then. It hands it to the
// first control that comes, once, and only while the person has done nothing: a press or a key says that
// they are reading or on their way. It ends as the window starts to close.
function handOnLate(el: HTMLElement, done: () => void) {
  const look = () => {
    if (document.activeElement !== el) return
    const first = firstLateControl(el)
    first?.focus({ preventScroll: true })
    if (!first || document.activeElement !== first) return
    // Enter may still be held from the button that opened the window.
    dropHeldKey()
    stop()
  }
  const act = (event: Event) => {
    // The repeat of a held key is what opened the window, no new act.
    if (!(event as KeyboardEvent).repeat) stop()
  }
  // The content may have come while the window's page was away: it is looked at as the focus returns.
  const back = (event: Event) => {
    if (event.target === el) look()
  }
  const arrivals = new MutationObserver(look)
  const end = () => {
    arrivals.disconnect()
    el.removeEventListener("focusin", back)
    for (const type of ["pointerdown", "keydown"]) document.removeEventListener(type, act, true)
  }
  const stop = () => {
    end()
    done()
  }
  arrivals.observe(el, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled", "hidden", "inert"] })
  el.addEventListener("focusin", back)
  for (const type of ["pointerdown", "keydown"]) document.addEventListener(type, act, true)
  return end
}

function WindowPopup({
  open,
  popup,
  before,
  giveBack,
  initial,
  late,
  ...props
}: React.ComponentProps<"div"> & {
  open: boolean
  popup: React.RefObject<HTMLElement | null>
  before: React.RefObject<Stand | null>
  giveBack: () => void
  initial: Dialog.Popup.Props["initialFocus"]
  late: boolean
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
  const first = React.useRef(initial)
  React.useInsertionEffect(() => {
    first.current = initial
  })
  // Once per opening: these effects also run as the window comes back with its page, to its own caret.
  const wasOpen = React.useRef(false)
  const waits = React.useRef(false)
  React.useLayoutEffect(() => {
    if (open && !wasOpen.current) waits.current = late
    if (!open || !waits.current || !popup.current) return
    return handOnLate(popup.current, () => void (waits.current = false))
  }, [open, late, popup])
  React.useLayoutEffect(() => {
    const el = popup.current
    const opens = open && !wasOpen.current
    wasOpen.current = open
    if (!opens || !el || el.contains(document.activeElement)) return
    const { current } = first
    const to = typeof current === "function" ? current("") : typeof current === "object" ? current?.current : null
    if (!(to instanceof HTMLElement)) return
    to.focus({ preventScroll: to === el })
    if (el.contains(document.activeElement)) return
    // A slider is hidden until it has measured itself, a frame or two after Base UI has asked again.
    // Until then the window has the keyboard, not the page behind it.
    el.focus({ preventScroll: true })
    let frames = 30
    const again = () => {
      if (document.activeElement !== el) return
      to.focus()
      if (document.activeElement === el && --frames) requestAnimationFrame(again)
    }
    requestAnimationFrame(again)
  }, [open, popup])
  React.useLayoutEffect(() => {
    if (open) return
    dropHeldKey()
    fadesOut(popup.current)
    giveBack()
  }, [open, popup, giveBack])
  return <div {...props} />
}

export {
  backFromPopover,
  backInPlace,
  beforeField,
  dropHeldKey,
  fadesOut,
  giveFocus,
  goalOf,
  mouseInHand,
  origins,
  present,
  standOf,
  useCloseFocus,
  useFieldReturnFocus,
  useReturnFocus,
  type Stand,
}
