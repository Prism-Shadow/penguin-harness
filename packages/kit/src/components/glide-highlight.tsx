"use client"

import * as React from "react"
import { useRender } from "@base-ui/react/use-render"
import { mergeProps } from "@base-ui/react/merge-props"
import { cn } from "../lib/utils"

type Box = { x: number; y: number; width: number; height: number }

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
 * pointer is away, and glides back to it on leave, instead of fading out.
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
  const [box, setBox] = React.useState<Box | null>(null)
  // The fill appears where it is first needed; only a move between items glides.
  const [instant, setInstant] = React.useState(true)

  const moveTo = (target: EventTarget | null) => {
    const el = root.current
    if (!el || !(target instanceof Element)) return
    const item = target.closest(itemSelector)
    if (!item || item === el || !el.contains(item)) return
    const outer = el.getBoundingClientRect()
    const inner = item.getBoundingClientRect()
    setInstant(box === null)
    setBox({
      x: inner.left - outer.left + el.scrollLeft - el.clientLeft,
      y: inner.top - outer.top + el.scrollTop - el.clientTop,
      width: inner.width,
      height: inner.height,
    })
  }
  const leave = () => {
    const resting = restSelector ? root.current?.querySelector(restSelector) : null
    if (resting) return moveTo(resting)
    setInstant(true)
    setBox(null)
  }
  // Rest on the item from the start.
  React.useEffect(() => {
    const resting = restSelector ? root.current?.querySelector(restSelector) : null
    if (resting) moveTo(resting)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restSelector])

  const highlight = (
    <span
      aria-hidden
      data-slot="glide-highlight-fill"
      data-instant={instant || undefined}
      data-visible={box !== null || undefined}
      className="pk-glide-highlight-fill pointer-events-none absolute top-0 left-0 -z-10"
      style={
        box
          ? { translate: `${box.x}px ${box.y}px`, width: box.width, height: box.height }
          : undefined
      }
    />
  )

  return useRender({
    defaultTagName: "div",
    render,
    ref: root,
    props: mergeProps<"div">(
      {
        className: cn("pk-glide-highlight relative isolate", className),
        onPointerOver: (event) => moveTo(event.target),
        onPointerLeave: leave,
        onFocus: (event) => {
          if ((event.target as Element).matches?.(":focus-visible")) moveTo(event.target)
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
