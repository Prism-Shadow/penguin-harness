"use client"

import * as React from "react"
import { cn } from "../lib/utils"

/**
 * How much of the end a middle cut keeps: the last path segment (from the last `/` or `\`), or a
 * number of characters. With no `tail`, a string with a separator keeps its last segment and any
 * other string keeps its last 6 characters (enough to tell two IDs apart).
 */
function splitTail(text: string, tail: number | "segment" | undefined) {
  if (typeof tail === "number") {
    const at = Math.max(0, text.length - Math.max(0, tail))
    return [text.slice(0, at), text.slice(at)] as const
  }
  // A trailing separator ("src/components/") keeps the segment before it.
  const from = /[/\\]$/.test(text) ? text.length - 2 : text.length - 1
  const sep = Math.max(text.lastIndexOf("/", from), text.lastIndexOf("\\", from))
  const at = sep > 0 ? sep : tail === "segment" ? 0 : Math.max(0, text.length - 6)
  return [text.slice(0, at), text.slice(at)] as const
}

/**
 * One line of text that never wraps and is cut with an ellipsis when it does not fit. `position`
 * says where the cut goes:
 *
 * - `"end"` (the default) for names and prose, where the start says the most.
 * - `"middle"` for paths, URLs, branch names and IDs, where the end tells two items apart: the
 *   head is cut and the tail (the file name, the last characters of an ID) always shows.
 *
 * While the text is cut, it carries its full text as a `title`. The DOM always holds the full
 * text, so a screen reader reads all of it and a selection copies all of it. Pass a plain string
 * as `children`.
 */
function Truncate({
  children,
  position = "end",
  tail,
  className,
  title,
  ...props
}: Omit<React.ComponentProps<"span">, "children"> & {
  children: string
  position?: "end" | "middle"
  /** With `position="middle"`: what always shows at the end. See `splitTail`. */
  tail?: number | "segment"
}) {
  const ref = React.useRef<HTMLSpanElement>(null)
  const [head, end] = position === "middle" ? splitTail(children, tail) : [children, ""]
  const [cut, setCut] = React.useState(false)

  React.useEffect(() => {
    const el = ref.current
    if (!el) return
    const update = () => {
      const parts = el.querySelectorAll<HTMLElement>("[data-truncate-part]")
      setCut(Array.from(parts).some((p) => p.scrollWidth > p.clientWidth + 1))
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [children, position, tail])

  return (
    <span
      ref={ref}
      data-slot="truncate"
      data-position={position}
      data-truncated={cut || undefined}
      title={title ?? (cut ? children : undefined)}
      className={cn("pk-truncate inline-flex max-w-full min-w-0 whitespace-pre", className)}
      {...props}
    >
      {head ? (
        <span data-truncate-part="head" className="min-w-0 truncate whitespace-pre">
          {head}
        </span>
      ) : null}
      {end ? (
        <span data-truncate-part="tail" className="max-w-full min-w-0 shrink-0 truncate whitespace-pre">
          {end}
        </span>
      ) : null}
    </span>
  )
}

export { Truncate, splitTail }
