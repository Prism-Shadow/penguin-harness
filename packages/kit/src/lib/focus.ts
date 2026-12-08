const TABBABLE =
  'input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), a[href], [contenteditable="true"], [tabindex]:not([tabindex="-1"])'

/**
 * Where a dialog or sheet puts focus when it opens: its first tabbable element outside the
 * footer, else its close button (the corner X first), else Base UI's default. A footer holds the actions, often a
 * destructive one, and focus on it means Enter right after opening confirms (DESIGN.md
 * principle 1: step in quickly, and safely).
 */
export function initialFocusOutsideFooter(popup: HTMLElement | null): HTMLElement | true {
  if (!popup) return true
  const tabbables = Array.from(popup.querySelectorAll<HTMLElement>(TABBABLE)).filter(
    (el) => el.getClientRects().length > 0 && !el.closest("[inert]")
  )
  const body = tabbables.find(
    (el) =>
      !el.closest('[data-slot$="-footer"]') && !el.matches('[data-slot$="-close"]')
  )
  if (body) return body
  // The popup's own close button (the corner X) before a close button in the footer.
  return (
    tabbables.find((el) => el.parentElement === popup && el.matches('[data-slot$="-close"]')) ??
    tabbables.find((el) => el.matches('[data-slot$="-close"]')) ??
    true
  )
}
