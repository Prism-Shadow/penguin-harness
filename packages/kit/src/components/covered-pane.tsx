"use client"

import * as React from "react"
import { useSwapAnimation } from "../lib/presence"
import { useComposedRefs } from "../lib/text"
import { cn } from "../lib/utils"

const FOCUSABLE =
  'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * A pane with a cover laid over it while `cover` is given: a panel whose machine is away, a box that
 * takes no input now. What is under the cover stays mounted and keeps its size, neither drawn nor
 * reachable; without a cover the pane is as it is. A cover is announced as it comes and as its words
 * change. Focus that was under it moves to its first control and goes back once it is gone.
 *
 * `fill` takes the box `className` gives it and scrolls a long cover; `fit` is as tall as the taller
 * of the two, for a pane whose own content gives it its height.
 */
function CoveredPane({
  className,
  cover,
  coverClassName,
  variant = "fill",
  returnFocus,
  ref,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  /** What stands over the pane; absent, null or false while nothing does. */
  cover?: React.ReactNode
  coverClassName?: string
  variant?: "fill" | "fit"
  /** Where focus goes from a cover that leaves; default the control that had it before. */
  returnFocus?: () => HTMLElement | null | undefined
}) {
  const covered = cover !== undefined && cover !== null && cover !== false
  const rootRef = React.useRef<HTMLDivElement>(null)
  const paneRef = React.useRef<HTMLDivElement>(null)
  const coverRef = React.useRef<HTMLDivElement>(null)
  const composedRef = useComposedRefs(rootRef, ref)
  const focus = useCoverFocus(covered, paneRef, coverRef, returnFocus)
  const fit = variant === "fit"
  // A pane that keeps its height swaps in place; a box of the page's flow changes at once.
  useSwapAnimation(rootRef, covered, { fade: !fit })
  return (
    <div
      ref={composedRef}
      data-slot="covered-pane"
      data-covered={covered ? "" : undefined}
      className={cn("rounded-[inherit]", fit ? "grid" : "relative", className)}
      {...props}
    >
      <div
        ref={paneRef}
        inert={covered}
        className={cn(fit ? "col-start-1 row-start-1 min-w-0" : "h-full", covered && "invisible")}
      >
        {children}
      </div>
      <div
        ref={coverRef}
        data-slot="cover"
        role="status"
        {...focus}
        tabIndex={covered ? -1 : undefined}
        className={cn(
          "flex items-center justify-center rounded-[inherit] outline-none",
          fit ? "col-start-1 row-start-1 min-w-0" : "absolute inset-0",
          covered && !fit && "overflow-y-auto",
          covered ? "bg-background px-4 py-6" : "pointer-events-none",
          covered && coverClassName
        )}
      >
        {covered && (fit ? cover : <div className="m-auto w-full max-w-xl">{cover}</div>)}
      </div>
    </div>
  )
}

/** Focus across a cover's coming and going. Focus anywhere else on the page is never taken. */
function useCoverFocus(
  covered: boolean,
  paneRef: React.RefObject<HTMLElement | null>,
  coverRef: React.RefObject<HTMLElement | null>,
  returnFocus: (() => HTMLElement | null | undefined) | undefined
) {
  const was = React.useRef(covered)
  // What in the cover has focus, or had it when it was removed.
  const held = React.useRef<Element | null>(null)
  // What had focus in the pane when the cover came.
  const left = React.useRef<HTMLElement | null>(null)
  React.useLayoutEffect(() => {
    const cover = coverRef.current
    const pane = paneRef.current
    const active = document.activeElement
    const lost = active === null || active === document.body || active === cover
    const first = () => cover?.querySelector<HTMLElement>(FOCUSABLE) ?? cover
    if (covered && !was.current) {
      if (active instanceof HTMLElement && pane?.contains(active)) {
        left.current = active
        first()?.focus()
      }
    } else if (covered) {
      if (held.current && !held.current.isConnected && lost) first()?.focus()
    } else if (was.current && held.current && lost) {
      const back = returnFocus?.() ?? left.current
      if (back && pane?.contains(back)) back.focus()
    }
    if (!covered) {
      held.current = null
      left.current = null
    }
    was.current = covered
  })
  return {
    onFocus: (event: React.FocusEvent<HTMLElement>) => {
      held.current = event.target
    },
    onBlur: (event: React.FocusEvent<HTMLElement>) => {
      const leaving = event.target
      // Read after the commit that may be removing it: a control removed while it had focus stays
      // held for the effect above; focus that the reader moved elsewhere is let go.
      queueMicrotask(() => {
        if (held.current !== leaving || !leaving.isConnected) return
        if (!coverRef.current?.contains(document.activeElement)) held.current = null
      })
    },
  }
}

export { CoveredPane }
