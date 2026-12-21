"use client"

import * as React from "react"
import { useRender } from "@base-ui/react/use-render"
import { mergeProps } from "@base-ui/react/merge-props"
import { place } from "../lib/indicator"
import { cn } from "../lib/utils"

/**
 * One hover fill that glides from item to item instead of each item lighting up on its own: a
 * list of Items, a row of nav links, a grid of tiles. It follows the pointer and keyboard focus
 * over any descendant matching `itemSelector`, enters in place (it does not fly in from the last
 * item it left) and fades out when the pointer leaves. It is decoration only: `aria-hidden`, under
 * the items, and the items keep their own focus rings. Under reduced motion it jumps.
 *
 * An Item's own hover fill is turned off inside it, so there is one fill, not two; other items
 * should have none of their own (a plain link, a ghost button without `hover:bg-*`).
 *
 * With `restSelector` the fill rests on the item it matches (the current page's link) while the
 * pointer is away, glides back to it on leave, and follows it when it moves (a route change from
 * the keyboard, Back, the command palette).
 */
function GlideHighlight({
  className,
  children,
  itemSelector = "[data-slot=item], a, button",
  restSelector,
  render,
  ...props
}: useRender.ComponentProps<"div"> & {
  /** Which descendants the fill moves to. */
  itemSelector?: string
  /** The item the fill rests on while the pointer is away, such as `[aria-current=page]`. */
  restSelector?: string
}) {
  const root = React.useRef<HTMLElement | null>(null)
  const fill = React.useRef<HTMLSpanElement>(null)
  // Whether the pointer or keyboard focus is on an item, so a moved rest item waits for it to leave.
  const away = React.useRef(true)

  const moveTo = (target: EventTarget | null) => {
    const el = root.current
    if (!el || !fill.current || !(target instanceof Element)) return
    const item = target.closest<HTMLElement>(itemSelector)
    if (item && item !== el && el.contains(item)) place(el, fill.current, item, false)
  }
  const leave = () => {
    away.current = true
    const resting = restSelector ? root.current?.querySelector(restSelector) : null
    if (resting) return moveTo(resting)
    root.current?.removeAttribute("data-indicator")
  }
  // Rest on the item from the start, and follow it when it changes.
  React.useEffect(() => {
    const el = root.current
    if (!el || !restSelector) return
    leave()
    const mo = new MutationObserver(() => away.current && leave())
    mo.observe(el, { subtree: true, attributes: true, attributeFilter: ["aria-current", "data-active"] })
    return () => mo.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restSelector])

  const highlight = (
    <span
      ref={fill}
      aria-hidden
      data-slot="glide-highlight-fill"
      className="pk-glide-highlight-fill"
    />
  )

  return useRender({
    defaultTagName: "div",
    render,
    ref: root,
    props: mergeProps<"div">(
      {
        className: cn("pk-glide-highlight relative isolate", className),
        onPointerOver: (event) => {
          away.current = false
          moveTo(event.target)
        },
        onPointerLeave: leave,
        onFocus: (event) => {
          if ((event.target as Element).matches?.(":focus-visible")) {
            away.current = false
            moveTo(event.target)
          }
        },
        onBlur: (event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) leave()
        },
        children: (
          <>
            {highlight}
            {children}
          </>
        ),
      },
      props
    ),
    state: { slot: "glide-highlight" },
  })
}

export { GlideHighlight }
