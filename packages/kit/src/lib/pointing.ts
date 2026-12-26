// Whether a person pointed at something, or only had the pointer or the focus there. A hint opens for
// the first alone (owner 2026-12-24): a drawer that slides under a pointer at rest, a list that scrolls
// past it and a dialog that takes the focus as it opens are no question about what lies there.
// Plain comments: a doc comment would go into the kit's declarations, which have a limit.

let x = NaN
let y = NaN
let moved = false
let tabbed = false

if (typeof document !== "undefined") {
  const note = (event: PointerEvent) => {
    if (event.pointerType === "touch") return
    moved = event.clientX !== x || event.clientY !== y
    x = event.clientX
    y = event.clientY
  }
  document.addEventListener("pointermove", note, { capture: true, passive: true })
  document.addEventListener("pointerdown", note, { capture: true, passive: true })
  document.addEventListener("keydown", (event) => void (tabbed = event.key === "Tab"), true)
}

// The event came to an element because the page moved, not the pointer: it is where it last was. An
// enter comes before the move it belongs to is noted, a move after. One with no place noted before it is
// the page that loaded under a pointer at rest: if a person did point, their move follows at once.
export function isAtRest(event: { type: string; clientX: number; clientY: number }) {
  if (event.type === "pointermove") return !moved
  return Number.isNaN(x) || (event.clientX === x && event.clientY === y)
}

const POPUP = '[role="menu"], [role="menubar"], [role="listbox"], [role="dialog"], [role="alertdialog"]'

// The focus was given to the element, by a popup: one that closed gave it back, or one that opened
// took it in. Tab into an open popup is the person's own step.
export function isGivenFocus(event: Event | undefined) {
  if (!(event instanceof FocusEvent) || !(event.target instanceof Element)) return false
  const { target, relatedTarget: from } = event
  const into = target.closest(POPUP)
  if (into && !tabbed && (!(from instanceof Element) || from === into || !into.contains(from))) return true
  // The popup can be gone before focus lands; a popup trigger focused from nowhere was returned to.
  if (!(from instanceof Element)) return target.hasAttribute("aria-haspopup")
  const popup = from.closest(POPUP)
  return popup !== null && !popup.contains(target)
}
