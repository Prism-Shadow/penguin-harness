import * as React from "react"

type El = HTMLElement | null

const flagCounts = new WeakMap<HTMLElement, Map<string, number>>()

// Ref-counted presence flag (`data-*=""`) on a DOM element.
// Keeps state transitions out of CSS `:has()` without re-rendering ancestor trees.
export function incrementFlag(el: El | undefined, attr: string): () => void {
  if (!el) return () => {}
  let map = flagCounts.get(el)
  if (!map) {
    map = new Map()
    flagCounts.set(el, map)
  }
  map.set(attr, (map.get(attr) ?? 0) + 1)
  el.setAttribute(attr, "")
  let released = false
  return () => {
    if (released) return
    released = true
    const current = (map.get(attr) ?? 1) - 1
    if (current <= 0) {
      map.delete(attr)
      el.removeAttribute(attr)
    } else {
      map.set(attr, current)
    }
  }
}

// Mirrors an element's presence onto its direct parent or nearest matching ancestor while mounted
// and `active` is true. Runs in `useLayoutEffect` so the attribute is present before first paint.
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

// Synchronous React children inspection (unwrapping Fragments) so SSR and initial render
// emit the same `data-*` flag that client layout effects maintain.
export function hasChildElement(
  children: React.ReactNode,
  predicate: (el: React.ReactElement<Record<string, unknown>>) => boolean,
  deep = false,
): boolean {
  if (children == null || typeof children === "boolean") return false
  if (Array.isArray(children)) {
    for (let i = 0; i < children.length; i++) {
      if (hasChildElement(children[i], predicate, deep)) return true
    }
    return false
  }
  if (!React.isValidElement<Record<string, unknown>>(children)) return false
  if (children.type === React.Fragment) {
    return hasChildElement(children.props.children as React.ReactNode, predicate, deep)
  }
  if (predicate(children)) return true
  return deep && children.props.children !== undefined
    ? hasChildElement(children.props.children as React.ReactNode, predicate, true)
    : false
}

type ModalEntry = {
  popup: HTMLElement
  overlay: El
}

const modalEntries = new Set<ModalEntry>()

function modalPortalRoot(el: HTMLElement): HTMLElement {
  return (
    el.closest<HTMLElement>(
      '[data-slot="dialog-portal"], [data-slot="alert-dialog-portal"], [data-slot="sheet-portal"]',
    ) ?? el
  )
}

function syncModalStack() {
  const ordered = Array.from(modalEntries)
    .filter((entry) => entry.popup.isConnected && !entry.popup.classList.contains("pk-command-dialog"))
    .sort((a, b) => {
      const pa = modalPortalRoot(a.popup)
      const pb = modalPortalRoot(b.popup)
      if (pa === pb) return 0
      const pos = pa.compareDocumentPosition(pb)
      return pos & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1
    })

  let firstOpen = -1
  let lastOpen = -1
  for (let i = 0; i < ordered.length; i++) {
    if (ordered[i]!.popup.hasAttribute("data-open")) {
      if (firstOpen === -1) firstOpen = i
      lastOpen = i
    }
  }

  for (let i = 0; i < ordered.length; i++) {
    const entry = ordered[i]!
    entry.popup.toggleAttribute("data-nested-behind", lastOpen > i)
    entry.overlay?.toggleAttribute("data-nested-overlay", firstOpen !== -1 && i > firstOpen)
  }
}

// Registers a modal popup and its backdrop in DOM stacking order so nested dialogs/sheets step
// back and hide duplicate scrims via `data-nested-behind` / `data-nested-overlay`.
export function useModalStack(
  popup: El,
  overlayRef: React.RefObject<El>,
  enabled = true,
) {
  React.useLayoutEffect(() => {
    if (!enabled || !popup) return
    const entry: ModalEntry = { popup, overlay: overlayRef.current }
    modalEntries.add(entry)
    syncModalStack()
    const observer =
      typeof MutationObserver === "undefined"
        ? null
        : new MutationObserver(() => {
            entry.overlay = overlayRef.current
            syncModalStack()
          })
    observer?.observe(popup, { attributes: true, attributeFilter: ["data-open"] })
    return () => {
      observer?.disconnect()
      modalEntries.delete(entry)
      popup.removeAttribute("data-nested-behind")
      entry.overlay?.removeAttribute("data-nested-overlay")
      syncModalStack()
    }
  }, [popup, overlayRef, enabled])
}
