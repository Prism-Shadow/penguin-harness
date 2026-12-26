export const isNativeFn = (fn: unknown): boolean =>
  typeof fn === "function" && String(fn).includes("[native code]")

export const hasNativeRO = (): boolean =>
  typeof ResizeObserver !== "undefined" && isNativeFn(ResizeObserver)

export const hasNativeRAF = (): boolean =>
  typeof requestAnimationFrame === "function" && isNativeFn(requestAnimationFrame)

let styleEpoch = 0
let styleWatching = false
let reducedQuery: MediaQueryList | null = null
const styleListeners = new Set<() => void>()

function bumpStyleEpoch() {
  styleEpoch += 1
  for (const fn of styleListeners) fn()
}

export function ensureStyleWatch(): boolean {
  if (styleWatching) return true
  if (typeof document === "undefined" || typeof MutationObserver === "undefined") return false
  styleWatching = true
  new MutationObserver(bumpStyleEpoch).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme", "data-density", "data-motion", "class", "style"],
  })
  if (document.head) {
    new MutationObserver((records) => {
      for (const r of records) {
        for (const n of [...r.addedNodes, ...r.removedNodes]) {
          if (
            n instanceof HTMLStyleElement ||
            (n instanceof HTMLLinkElement && n.rel === "stylesheet")
          ) {
            bumpStyleEpoch()
            return
          }
        }
      }
    }).observe(document.head, { childList: true })
  }
  try {
    reducedQuery = window.matchMedia?.("(prefers-reduced-motion: reduce)") ?? null
    reducedQuery?.addEventListener?.("change", bumpStyleEpoch)
  } catch {
    reducedQuery = null
  }
  return true
}

export function getStyleEpoch(): number {
  ensureStyleWatch()
  return styleEpoch
}

export function getReducedMotionQuery(): MediaQueryList | null {
  ensureStyleWatch()
  return reducedQuery
}

export function onStyleChange(listener: () => void): () => void {
  ensureStyleWatch()
  styleListeners.add(listener)
  return () => styleListeners.delete(listener)
}
