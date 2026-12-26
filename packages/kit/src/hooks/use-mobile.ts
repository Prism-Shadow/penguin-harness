import * as React from "react"

const MOBILE_BREAKPOINT = 768
const MOBILE_QUERY = `(max-width: ${MOBILE_BREAKPOINT - 1}px)`
let mobileMatchMedia: typeof window.matchMedia | null = null
let mobileMql: MediaQueryList | null = null
const mobileListeners = new Set<() => void>()

function onMobileChange() {
  for (const fn of mobileListeners) fn()
}

function getMobileMql(): MediaQueryList | null {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return null
  if (mobileMatchMedia !== window.matchMedia) {
    mobileMql?.removeEventListener("change", onMobileChange)
    mobileMatchMedia = window.matchMedia
    mobileMql = window.matchMedia(MOBILE_QUERY)
    if (mobileListeners.size > 0) mobileMql.addEventListener("change", onMobileChange)
  }
  return mobileMql
}

function subscribeMobile(onChange: () => void) {
  const mql = getMobileMql()
  if (!mql) return () => {}
  if (mobileListeners.size === 0) mql.addEventListener("change", onMobileChange)
  mobileListeners.add(onChange)
  return () => {
    mobileListeners.delete(onChange)
    if (mobileListeners.size === 0) mobileMql?.removeEventListener("change", onMobileChange)
  }
}

function getIsMobile() {
  if (typeof window === "undefined") return false
  return window.innerWidth < MOBILE_BREAKPOINT
}

export function useIsMobile() {
  return React.useSyncExternalStore(subscribeMobile, getIsMobile, () => false)
}
