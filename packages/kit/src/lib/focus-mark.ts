import type * as React from "react"

/** Marks `box` with `name` while the keyboard's focus is on `at`: one attribute instead of a `:has()`. */
export function markFocus(box: Element | null, at: Element, name = "data-focus-visible") {
  box?.toggleAttribute(name, at.matches(":focus-visible"))
}

/** For a box that shows the ring of what stands in it. */
export const focusMark = {
  onFocusCapture: (event: React.FocusEvent) => markFocus(event.currentTarget, event.target),
  onBlurCapture: (event: React.FocusEvent) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) event.currentTarget.removeAttribute("data-focus-visible")
  },
}
