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
  const tabbables = Array.from(popup.querySelectorAll<HTMLElement>(TABBABLE)).filter(
    (el) => el.getClientRects().length > 0 && !el.closest("[inert]")
  )
  const outside = tabbables.filter(
    (el) =>
      !el.closest('[data-slot$="-footer"]') && !el.matches('[data-slot$="-close"]')
  )
  const control = outside.find(
    (el) => !el.closest("nav") && !outside.some((other) => other !== el && el.contains(other))
  )
  if (control) return control
  const body = outside[0]
  if (body) return body
  // The popup's own close button (the corner X) before a close button in the footer.
  return (
    tabbables.find((el) => el.parentElement === popup && el.matches('[data-slot$="-close"]')) ??
    tabbables.find((el) => el.matches('[data-slot$="-close"]')) ??
    true
  )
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
