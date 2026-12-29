import * as React from "react"
import { useLocation, useNavigationType } from "react-router"

/** The page's own scroll box, beside the sidebar: the window itself never scrolls. */
export const PAGE_ID = "site-page"
export const pageScroller = () => document.getElementById(PAGE_ID)

/**
 * Brings a heading to the top of the page's box. The box's own offset is set: `scrollIntoView` moves
 * every box around the page as well, and on a phone pushed the bar over the page out of sight.
 */
export function goToHeading(id: string) {
  const page = pageScroller()
  const heading = document.getElementById(id)
  if (!page || !heading || !page.contains(heading)) return false
  const room = parseFloat(getComputedStyle(heading).scrollMarginTop) || 0
  page.scrollTop += heading.getBoundingClientRect().top - page.getBoundingClientRect().top - room
  return true
}

/** The keys that scroll a window (Space, Page Down, End, the arrows) scroll the page's box when it has them. */
export const focusPage = () => pageScroller()?.focus({ preventScroll: true })

/** How far down each visit of a page was, by its entry in the browser's history. Kept through a reload. */
const VISITS = "kit-visits"
const visits = new Map<string, number>(before())
addEventListener("pagehide", () => {
  try {
    sessionStorage.setItem(VISITS, JSON.stringify([...visits].slice(-50)))
  } catch {
    /* storage can be unavailable; the page then starts at its top */
  }
})

function before(): [string, number][] {
  const [how] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[]
  if (how?.type !== "reload") return []
  try {
    return JSON.parse(sessionStorage.getItem(VISITS) ?? "[]")
  } catch {
    return []
  }
}

/** Pages load their text after they mount: how long a place further down is waited for. */
const PATIENCE = 2000

/**
 * What the browser does for a window that scrolls, for the page's own box: a new page starts at its
 * top, a link with a #name goes to that heading, and Back returns to where the reader was.
 */
export function usePageScroll() {
  const { pathname, hash, key } = useLocation()
  const how = useNavigationType()
  const back = React.useRef(false)
  back.current = how === "POP"

  // In step with the page's change: the shorter page that comes also moves the box, and that isn't
  // where the reader left this one.
  React.useLayoutEffect(() => {
    const page = pageScroller()
    if (!page) return
    const note = () => visits.set(key, page.scrollTop)
    page.addEventListener("scroll", note, { passive: true })
    return () => page.removeEventListener("scroll", note)
  }, [key])

  React.useLayoutEffect(() => {
    const page = pageScroller()
    if (!page) return
    const kept = back.current ? visits.get(key) : undefined
    const arrive = () => {
      if (kept !== undefined) {
        page.scrollTop = kept
        return Math.abs(page.scrollTop - kept) < 2
      }
      if (!hash) {
        page.scrollTop = 0
        return true
      }
      return goToHeading(decodeURIComponent(hash.slice(1)))
    }
    // As with a page the browser opens: the keys are the page's, and a screen reader says its name (site-shell.tsx).
    focusPage()
    if (arrive()) return
    // The rest of the page is on its way. The reader's own scrolling ends the wait.
    const grown = new ResizeObserver(() => arrive() && stop())
    const stop = () => {
      grown.disconnect()
      clearTimeout(timer)
      for (const type of ["wheel", "touchstart", "keydown"]) removeEventListener(type, stop)
    }
    const timer = setTimeout(stop, PATIENCE)
    if (page.firstElementChild) grown.observe(page.firstElementChild)
    for (const type of ["wheel", "touchstart", "keydown"]) addEventListener(type, stop, { passive: true })
    return stop
    // The key alone changes when the same link is pressed again, which goes there again.
  }, [pathname, hash, key])
}
