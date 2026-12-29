import * as React from "react"

type El = HTMLElement | null

const flagCounts = new WeakMap<HTMLElement, Map<string, number>>()

// A flag on an element that several can hold: instead of a `:has()`, and nothing renders for it.
export function incrementFlag(el: El | undefined, attr: string): () => void {
  if (!el) return () => {}
  const counts = flagCounts.get(el) ?? new Map<string, number>()
  flagCounts.set(el, counts)
  const before = counts.get(attr) ?? 0
  // Drawn by the parent itself: it keeps it.
  if (!before && el.hasAttribute(attr)) return () => {}
  counts.set(attr, before + 1)
  if (!before) el.setAttribute(attr, "")
  let released = false
  return () => {
    if (released) return
    released = true
    const rest = counts.get(attr)! - 1
    counts.set(attr, rest)
    if (!rest) el.removeAttribute(attr)
  }
}

// Marks an element's parent, or the nearest ancestor that matches, before the first paint.
export function useAncestorFlag(
  ref: React.RefObject<El>,
  target: string,
  attr: string,
  active = true,
) {
  React.useLayoutEffect(() => {
    if (!active) return
    const el = ref.current
    if (!el) return
    const host =
      target === "parent"
        ? el.parentElement
        : (el.parentElement?.closest<HTMLElement>(target) ?? null)
    return incrementFlag(host, attr)
  }, [ref, target, attr, active])
}

// Whether such an element is among the children: the same flag for a page that never runs a script.
export function hasChildElement(
  children: React.ReactNode,
  predicate: (el: React.ReactElement<Record<string, unknown>>) => boolean,
  deep = false,
): boolean {
  if (Array.isArray(children)) return children.some((child) => hasChildElement(child, predicate, deep))
  if (!React.isValidElement<Record<string, unknown>>(children)) return false
  if (children.type === React.Fragment) {
    return hasChildElement(children.props.children as React.ReactNode, predicate, deep)
  }
  if (predicate(children)) return true
  return deep && children.props.children !== undefined
    ? hasChildElement(children.props.children as React.ReactNode, predicate, true)
    : false
}

const modals = new Map<HTMLElement, React.RefObject<El>>()

/** The windows on the page in the order they lie: those under another step back, and only the lowest dims the page. */
function syncModalStack() {
  const portal = (el: HTMLElement) => el.closest('[data-slot$="dialog-portal"], [data-slot="sheet-portal"]') ?? el
  const ordered = [...modals.keys()]
    .filter((popup) => popup.isConnected)
    .sort((a, b) => (portal(a).compareDocumentPosition(portal(b)) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))
  const open = ordered.map((popup) => popup.hasAttribute("data-open"))
  ordered.forEach((popup, i) => {
    popup.toggleAttribute("data-nested-behind", open.lastIndexOf(true) > i)
    modals.get(popup)?.current?.toggleAttribute("data-nested-overlay", open.includes(true) && i > open.indexOf(true))
  })
}

/** A ref for the popup of a window: nested ones step back and hide a second scrim. */
export function useModalStack(overlay: React.RefObject<El>, enabled = true) {
  return React.useCallback(
    (popup: HTMLElement | null) => {
      if (!enabled || !popup) return
      modals.set(popup, overlay)
      syncModalStack()
      const opens = new MutationObserver(syncModalStack)
      opens.observe(popup, { attributes: true, attributeFilter: ["data-open"] })
      return () => {
        opens.disconnect()
        modals.delete(popup)
        syncModalStack()
      }
    },
    [overlay, enabled]
  )
}
