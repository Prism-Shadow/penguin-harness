import * as React from "react"

/** What a press that closes a row finds, in px, read while the layout is clean. */
type Press = {
  /** How far the line stands from its own place in the row: more than 0 while it is pinned. */
  by: number
  /** The space above the body. */
  gap: number
  /** How much of the body the pinned head covers. */
  covered: number
  scrollTop: number
}

export type HeldLine = {
  open: boolean
  /** The body's inner box. */
  body: React.RefObject<HTMLDivElement | null>
  /** Set by the press that closes the row; null at any other time. */
  press: React.RefObject<Press | null>
}

const viewOf = (el: HTMLElement | null) =>
  el?.closest<HTMLElement>("[data-slot=message-scroller-viewport]") ?? null

/** Where the pressed line stands. Null outside a MessageScroller, where nothing is pinned. */
export function readPress(row: HTMLElement | null, body: HTMLElement | null): Press | null {
  const view = viewOf(row)
  const head = row?.querySelector<HTMLElement>(":scope > [data-sticky-head]")
  if (!row || !body || !view || !head) return null
  const box = head.getBoundingClientRect()
  // The room a head has around its line while it can be pinned is taken back by its margin.
  const own = row.getBoundingClientRect().top + (parseFloat(getComputedStyle(head).marginTop) || 0)
  return {
    by: Math.round((box.top - own) * devicePixelRatio) / devicePixelRatio,
    gap: parseFloat(getComputedStyle(body).marginTop) || 0,
    covered: box.bottom - body.getBoundingClientRect().top,
    scrollTop: view.scrollTop,
  }
}

/**
 * Keeps the line of a row in its place while a press on it closes the row. Pinned at the top of a
 * MessageScroller, the line's own place lies above the view: as the row closes the line would go
 * back there, out of sight. So the view goes to that place in the same frame, and the body starts
 * as far above the line as the view has moved. Nothing on the page moves, the body folds from what
 * can be seen of it, and what the pinned head covered stays covered.
 *
 * Opened again before it has closed, the row gets its whole body back once the opening has run,
 * and the view goes back with it.
 *
 * Call it below the collapsible's panel: its effect has to run before the panel measures.
 */
export function useHeldLine({ open, body: bodyRef, press }: HeldLine) {
  const above = React.useRef(0)
  React.useLayoutEffect(() => {
    const body = bodyRef.current
    const view = viewOf(body)
    const panel = body?.parentElement
    if (!body || !view || !panel) return
    const whole = () => {
      above.current = 0
      body.style.marginTop = ""
      body.style.clipPath = ""
    }
    if (!open) {
      const found = press.current
      press.current = null
      if (!found || found.by <= 0) return
      const { by, gap, covered, scrollTop } = found
      above.current = by
      // Writes only, the view last: the browser lays the page out once for all of them.
      body.style.marginTop = `${gap - by}px`
      if (covered > 0) body.style.clipPath = `inset(${covered}px -100vw -100vh)`
      view.scrollTop = scrollTop - by
      // A closed body that stays mounted (`keepMounted`) opens whole again the next time.
      const hiding = new MutationObserver(() => panel.hidden && whole())
      hiding.observe(panel, { attributeFilter: ["hidden"] })
      return () => hiding.disconnect()
    }
    if (above.current === 0) return
    let live = true
    const frame = () => new Promise((done) => requestAnimationFrame(done))
    void (async () => {
      await frame()
      await frame()
      await Promise.allSettled(panel.getAnimations?.().map((a) => a.finished) ?? [])
      // The collapsible lets go of the body's height as its opening ends.
      await frame()
      if (!live) return
      const to = view.scrollTop + above.current
      whole()
      view.scrollTop = to
    })()
    return () => {
      live = false
    }
  }, [open, bodyRef, press])
}
