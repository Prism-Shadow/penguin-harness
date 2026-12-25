const TABBABLE =
  'input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), a[href], [contenteditable="true"], [tabindex]:not([tabindex="-1"])'

// Where a dialog or sheet puts focus when it opens: its first control outside the footer and
// outside the dialog's own navigation (a `nav`, such as a settings dialog's section list), else
// its first tabbable element outside the footer, else a close button of its content,
// else the window itself: a ring round the corner X is the loudest thing in a window that has just
// opened, and says nothing (owner 2026-12-24). It returns the window, not `true`, so the focus is
// there in the step that opens it (lib/return-focus.tsx). A footer holds the actions, often a destructive one, and focus on it means
// Enter right after opening confirms (DESIGN.md principle 1: step in quickly, and safely). A
// section list is where the dialog already is, so focus on it says nothing and draws a ring on
// the selected row; a scroll region made tabbable for the keyboard is passed over for the first
// control inside it. So is a "?" (InfoPopover): it explains the title or a label beside it, and a
// window that opens on it seems to ask for help first.
export function initialFocusOutsideFooter(popup: HTMLElement | null): HTMLElement | true {
  if (!popup) return true
  const all = popup.querySelectorAll<HTMLElement>(TABBABLE)
  const isVisible = (el: HTMLElement) =>
    !el.hidden && !el.closest("[inert]") && el.getClientRects().length > 0
  const containers: HTMLElement[] = []
  const navs: HTMLElement[] = []
  const closes: HTMLElement[] = []
  for (let i = 0; i < all.length; i++) {
    const el = all[i]!
    if (el.closest('[data-slot$="-footer"]') || el.matches('[data-slot="info-popover-trigger"]')) continue
    if (el.matches('[data-slot$="-close"]')) {
      closes.push(el)
      continue
    }
    if (el.closest("nav")) {
      navs.push(el)
      continue
    }
    if (!isVisible(el)) continue
    if (!el.querySelector(TABBABLE)) return el
    containers.push(el)
  }
  if (containers.length > 0) {
    const visibleNavs = navs.filter(isVisible)
    const leaf = containers.find(
      (el) =>
        !containers.some((other) => other !== el && el.contains(other)) &&
        !visibleNavs.some((other) => el.contains(other))
    )
    if (leaf) return leaf
    const firstNav = visibleNavs[0]
    if (
      firstNav &&
      Boolean(firstNav.compareDocumentPosition(containers[0]!) & Node.DOCUMENT_POSITION_FOLLOWING)
    ) {
      return firstNav
    }
    return containers[0]!
  }
  const nav = navs.find(isVisible)
  if (nav) return nav
  // The corner X is a child of the window itself.
  const close = closes.filter(isVisible)
  return close.find((el) => el.parentElement !== popup) ?? (popup.hasAttribute("tabindex") && isVisible(popup) ? popup : (close[0] ?? true))
}

// Where a popover puts focus when it opens: on a calendar's focusable day (the selected day,
// else today) when the popover holds one, as the APG date picker dialog does, so arrow keys work
// at once; otherwise Base UI's default (the first tabbable element). Touch opens keep Base UI's
// default, which focuses the popup itself so no on-screen keyboard appears.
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
