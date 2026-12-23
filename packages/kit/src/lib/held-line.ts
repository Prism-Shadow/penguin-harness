import * as React from "react"

/** Where a row's line of text starts and where its head's box ends, in window px. */
type LinePlace = { top: number; end: number }

export type HeldLine = {
  open: boolean
  row: React.RefObject<HTMLElement | null>
  /** Where the row's line stood as a press closed the row; null at any other time. */
  pressedAt: React.RefObject<LinePlace | null>
}

/** The line's top leaves out the padding its head has while it can be pinned. */
export function linePlace(row: HTMLElement | null): LinePlace | null {
  const head = row?.querySelector<HTMLElement>(":scope > [data-sticky-head]")
  if (!head) return null
  const { top, bottom } = head.getBoundingClientRect()
  return { top: top + (parseFloat(getComputedStyle(head).paddingTop) || 0), end: bottom }
}

/**
 * Keeps the line of a row in its place while a press on it closes the row. Pinned at the top of a
 * MessageScroller, the line's own place lies above the view: as the row closes the line would go
 * back there, out of sight. So the view goes to that place in the same frame, and the body starts
 * as far above the line as the view has moved. Nothing on the page moves, the body folds from what
 * can be seen of it, and what the pinned head covered stays covered.
 *
 * Returns the ref of the body's inner box. Opened again before it has closed, the row gets its
 * whole body back once the opening has run, and the view goes back with it.
 */
export function useHeldLine({ open, row, pressedAt }: HeldLine) {
  const ref = React.useRef<HTMLDivElement>(null)
  const above = React.useRef(0)
  React.useLayoutEffect(() => {
    const body = ref.current
    const view = body?.closest<HTMLElement>("[data-slot=message-scroller-viewport]")
    if (!body || !view) return
    /** Moves the start of the body `by` px further above the line, and the view with it. */
    const shift = (by: number) => {
      const top = view.scrollTop
      body.style.marginTop = ""
      body.style.clipPath = ""
      above.current += by
      if (above.current > 0) {
        body.style.marginTop = `${(parseFloat(getComputedStyle(body).marginTop) || 0) - above.current}px`
      }
      view.scrollTop = top - by
    }
    const panel = body.parentElement
    if (!open) {
      const from = pressedAt.current
      const to = linePlace(row.current)
      pressedAt.current = null
      if (!from || !to) return
      const by = Math.round((from.top - to.top) * devicePixelRatio) / devicePixelRatio
      if (by <= 0) return
      shift(by)
      const covered = from.end - body.getBoundingClientRect().top
      if (covered > 0) body.style.clipPath = `inset(${covered}px -100vw -100vh)`
      // A closed body that stays mounted (`keepMounted`) opens whole again the next time.
      const hiding = new MutationObserver(() => {
        if (!panel?.hidden) return
        above.current = 0
        body.style.marginTop = ""
        body.style.clipPath = ""
      })
      if (panel) hiding.observe(panel, { attributeFilter: ["hidden"] })
      return () => hiding.disconnect()
    }
    if (above.current === 0) return
    let live = true
    const frame = () => new Promise((done) => requestAnimationFrame(done))
    void (async () => {
      await frame()
      await frame()
      await Promise.allSettled(panel?.getAnimations?.().map((a) => a.finished) ?? [])
      // The collapsible lets go of the body's height as its opening ends.
      await frame()
      if (live) shift(-above.current)
    })()
    return () => {
      live = false
    }
  }, [open, row, pressedAt])
  return ref
}
