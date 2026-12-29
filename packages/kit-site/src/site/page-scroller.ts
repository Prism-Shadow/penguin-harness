import * as React from "react"
import { useLocation, useNavigationType } from "react-router"

/** The page's own scroll box, beside the sidebar: the window itself never scrolls. */
export const PAGE_ID = "site-page"
export const pageScroller = () => document.getElementById(PAGE_ID)

/** How far down each visit of a page was, by its entry in the browser's history. */
const visits = new Map<string, number>()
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

  React.useEffect(() => {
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
      const heading = document.getElementById(decodeURIComponent(hash.slice(1)))
      heading?.scrollIntoView({ block: "start" })
      return heading !== null
    }
    // The keys that scroll a window (Space, Page Down, the arrows) scroll the page from the start.
    if (document.activeElement === document.body || document.activeElement === null) page.focus({ preventScroll: true })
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
