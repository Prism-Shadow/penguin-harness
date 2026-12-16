const TABBABLE =
  'input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), a[href], [contenteditable="true"], [tabindex]:not([tabindex="-1"])'

/**
 * Where a dialog or sheet puts focus when it opens: its first control outside the footer and
 * outside the dialog's own navigation (a `nav`, such as a settings dialog's section list), else
 * its first tabbable element outside the footer, else its close button (the corner X first), else
 * Base UI's default. A footer holds the actions, often a destructive one, and focus on it means
 * Enter right after opening confirms (DESIGN.md principle 1: step in quickly, and safely). A
 * section list is where the dialog already is, so focus on it says nothing and draws a ring on
 * the selected row; a scroll region made tabbable for the keyboard is passed over for the first
 * control inside it.
 */
export function initialFocusOutsideFooter(popup: HTMLElement | null): HTMLElement | true {
  if (!popup) return true
  const all = popup.querySelectorAll<HTMLElement>(TABBABLE)
  const visible = new WeakMap<HTMLElement, boolean>()
  const isVisible = (el: HTMLElement) => {
    let v = visible.get(el)
    if (v === undefined) {
      v = !el.hidden && !el.closest("[inert]") && el.getClientRects().length > 0
      visible.set(el, v)
    }
    return v
  }
  const outside: HTMLElement[] = []
  let firstCloseDirect: HTMLElement | null = null
  let firstCloseAny: HTMLElement | null = null
  for (let i = 0; i < all.length; i++) {
    const el = all[i]!
    if (el.closest('[data-slot$="-footer"]')) continue
    if (el.matches('[data-slot$="-close"]')) {
      if (!firstCloseDirect && el.parentElement === popup && isVisible(el)) firstCloseDirect = el
      else if (!firstCloseAny && isVisible(el)) firstCloseAny = el
      continue
    }
    if (!isVisible(el)) continue
    outside.push(el)
    if (!el.closest("nav") && !el.querySelector(TABBABLE)) return el
  }
  const control = outside.find(
    (el) => !el.closest("nav") && !outside.some((other) => other !== el && el.contains(other))
  )
  if (control) return control
  if (outside[0]) return outside[0]
  return firstCloseDirect ?? firstCloseAny ?? true
}

/**
 * Where a popover puts focus when it opens: on a calendar's focusable day (the selected day,
 * else today) when the popover holds one, as the APG date picker dialog does, so arrow keys work
 * at once; otherwise Base UI's default (the first tabbable element). Touch opens keep Base UI's
 * default, which focuses the popup itself so no on-screen keyboard appears.
 */
export function initialFocusInPopover(
  popup: HTMLElement | null,
  openType: string
): HTMLElement | true {
  if (!popup || openType === "touch") return true
  return (
    popup.querySelector<HTMLElement>('[data-slot="calendar"] button[data-day][tabindex="0"]') ??
    true
  )
}
