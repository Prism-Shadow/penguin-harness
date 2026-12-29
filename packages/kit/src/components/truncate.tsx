"use client"

import * as React from "react"
import { cutOf, endKeepCount, keepCut, middleCut, splitName, splitTail } from "../lib/truncate-cut"
import { cn } from "../lib/utils"

/**
 * One line of text that never wraps and is cut with an ellipsis when it does not fit. `position`
 * says where the cut goes:
 *
 * - `"end"` (the default) for names and prose, where the start says the most.
 * - `"middle"` for paths, URLs, branch names and IDs, where the end tells two items apart. A path
 *   shows whole, or as `…/` and its whole file name, or (only when that does not fit) as its file
 *   name cut inside the stem with the extension kept (`windows-progr….nsh`). An ID keeps its last
 *   characters and cuts the head.
 *
 * While the text is cut, it carries its full text as a `title`. The DOM always holds the full
 * text, so a screen reader reads all of it and a selection copies all of it. Pass a plain string
 * as `children`. It publishes `data-cut` (its state) and `data-keep`: the px width of its least
 * form, the least a row should leave it before giving way elsewhere (a path: its file name cut
 * inside the stem, keeping the stem's first 4 characters and the extension; an ID: `…` and its
 * tail; an end cut: its first two words or 10 characters, whichever is shorter, and `…`).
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
  /**
   * With `position="middle"`: what always shows at the end: the last path segment, or a number of
   * characters. By default a string with a separator keeps its last segment, any other its last 6
   * characters.
   */
  tail?: number | "segment"
}) {
  const ref = React.useRef<HTMLSpanElement>(null)
  const [head, end] = position === "middle" ? splitTail(children, tail) : [children, ""]
  // A path's tail starts at a separator and has a name after it.
  const path = position === "middle" && head !== "" && /^[/\\][^/\\]/.test(end)
  const name = path ? splitName(end) : undefined
  const [isCut, setCut] = React.useState(false)
  const [collapsed, setCollapsed] = React.useState(false)

  // Before the first paint.
  React.useLayoutEffect(() => {
    if (!ref.current) return
    const how = { text: children, isEnd: position === "end", isPath: path }
    return keepCut(ref.current, cutOf(ref.current, how, (mode) => {
      setCollapsed(mode === "collapsed")
      setCut(mode !== "none")
    }))
  }, [children, position, tail, path])

  return (
    <span
      ref={ref}
      data-slot="truncate"
      data-position={position}
      data-truncated={isCut || undefined}
      title={title ?? (isCut ? children : undefined)}
      className={cn("pk-truncate inline-flex max-w-full min-w-0 whitespace-pre", className)}
      {...props}
    >
      {head ? (
        <span data-truncate-part="head" className="min-w-0 truncate whitespace-pre">
          {head}
        </span>
      ) : null}
      {collapsed ? (
        <span aria-hidden="true" data-truncate-ellipsis="" className="shrink-0">
          …
        </span>
      ) : null}
      {end ? (
        <span data-truncate-part="tail" className="max-w-full min-w-0 shrink-0 truncate whitespace-pre">
          {name ? (
            <bdi dir="ltr" data-truncate-name="">
              {name.sep ? <span data-truncate-name-part="sep">{name.sep}</span> : null}
              <span data-truncate-name-part="stem">{name.stem}</span>
              {name.end ? <span data-truncate-name-part="end">{name.end}</span> : null}
            </bdi>
          ) : (
            <bdi dir="ltr">{end}</bdi>
          )}
        </span>
      ) : null}
      {position === "middle" && head ? <span aria-hidden="true" data-truncate-spacer="" style={{ display: "none" }} /> : null}
    </span>
  )
}

export { Truncate, splitTail, splitName, middleCut, endKeepCount }
