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

const ellipsisWidths = new Map<string, number>()

/** The width of "…" in an element's font, measured once per font on a canvas. */
function ellipsisWidth(style: CSSStyleDeclaration) {
  const font = style.font
  if (!font) return undefined
  let width = ellipsisWidths.get(font)
  if (width === undefined) {
    const context = document.createElement("canvas").getContext?.("2d")
    if (!context) return undefined
    context.font = font
    width = context.measureText("…").width
    ellipsisWidths.set(font, width)
  }
  return width
}

/**
 * A cut head is as wide as the room it is given, but its text ends at a whole character, so up to
 * one character of space is left between the ellipsis and the tail. This narrows the head to the
 * characters that show plus the ellipsis, so the tail starts right after it.
 */
function closeGap(head: HTMLElement) {
  const text = head.firstChild
  if (!(text instanceof Text) || head.scrollWidth <= head.clientWidth + 1) return
  if (typeof document.createRange !== "function") return
  const range = document.createRange()
  if (typeof range.getBoundingClientRect !== "function") return
  const style = getComputedStyle(head)
  const dots = ellipsisWidth(style)
  if (dots === undefined) return
  const box = head.getBoundingClientRect()
  const rtl = style.direction === "rtl"
  const room = box.width - dots
  /** How far the first `count` characters reach from the head's start. */
  const reach = (count: number) => {
    range.setStart(text, 0)
    range.setEnd(text, count)
    const rect = range.getBoundingClientRect()
    return rtl ? box.right - rect.left : rect.right - box.left
  }
  // The most characters that fit before the ellipsis.
  let low = 0
  let high = text.length
  while (low < high) {
    const mid = Math.ceil((low + high) / 2)
    if (reach(mid) <= room) low = mid
    else high = mid - 1
  }
  if (low === 0) return
  // A code point is never split, so the count the browser keeps is the same.
  const shown = reach(low)
  // Half a pixel of slack, so rounding never costs the last character.
  if (shown > 0 && shown + dots + 0.5 < box.width) head.style.maxWidth = `${shown + dots + 0.5}px`
}

/**
 * How a middle cut spends the room it has (px), from the parts' natural widths:
 *
 * - `"none"`: everything fits.
 * - `"head"`: the head is cut with an ellipsis and the tail shows whole (at least `minHead`, the
 *   first few characters of the head plus the ellipsis, fits before the tail).
 * - `"collapsed"`: the head is only the ellipsis, the tail shows whole (`…/refresh.ts`): never a
 *   head letter without its ellipsis.
 * - `"tail"`: the tail alone does not fit; it is cut at its start (`…esh.test.ts`) so its end,
 *   the part the middle cut exists to keep, still shows.
 */
function middleCut(
  room: number,
  { head, tail, minHead, dots }: { head: number; tail: number; minHead: number; dots: number }
): "none" | "head" | "collapsed" | "tail" {
  if (room + 0.5 >= head + tail) return "none"
  if (room - tail >= minHead) return "head"
  if (room - tail >= dots) return "collapsed"
  return "tail"
}

/** How far the first `count` characters of an element's text reach, or undefined unmeasurable. */
function textReach(el: HTMLElement, count: number) {
  const text = el.firstChild
  if (!(text instanceof Text) || typeof document.createRange !== "function") return undefined
  const range = document.createRange()
  if (typeof range.getBoundingClientRect !== "function") return undefined
  range.setStart(text, 0)
  range.setEnd(text, Math.min(count, text.length))
  return range.getBoundingClientRect().width
}

/** Inline styles a cut state sets on the parts; cleared before every measure. */
const SR_ONLY: Partial<CSSStyleDeclaration> = {
  position: "absolute",
  width: "1px",
  height: "1px",
  overflow: "hidden",
  clipPath: "inset(50%)",
}

/**
 * A tail cut at its start keeps whole characters, so up to one character of space is left before
 * its ellipsis. This narrows the tail to the characters that show plus the ellipsis.
 */
function closeTailGap(tail: HTMLElement, dots: number) {
  const text = tail.firstElementChild?.firstChild
  if (!(text instanceof Text) || typeof document.createRange !== "function") return
  const range = document.createRange()
  if (typeof range.getBoundingClientRect !== "function") return
  const room = tail.getBoundingClientRect().width - dots
  const length = text.length
  const reach = (count: number) => {
    range.setStart(text, length - count)
    range.setEnd(text, length)
    return range.getBoundingClientRect().width
  }
  let low = 0
  let high = length
  while (low < high) {
    const mid = Math.ceil((low + high) / 2)
    if (reach(mid) <= room) low = mid
    else high = mid - 1
  }
  if (low === 0) return
  const shown = reach(low)
  if (shown + dots + 0.5 < room + dots) tail.style.maxWidth = `${shown + dots + 0.5}px`
}

function resetParts(head: HTMLElement | undefined, tail: HTMLElement | undefined) {
  if (head) {
    for (const key of ["maxWidth", "minWidth", "position", "width", "height", "overflow", "clipPath"] as const) head.style[key] = ""
    delete head.dataset.headCollapsed
  }
  if (tail) {
    tail.style.direction = ""
    tail.style.maxWidth = ""
    delete tail.dataset.tailCut
  }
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
  const [collapsed, setCollapsed] = React.useState(false)

  React.useEffect(() => {
    const el = ref.current
    if (!el) return
    const update = () => {
      const parts = Array.from(el.querySelectorAll<HTMLElement>("[data-truncate-part]"))
      const headPart = parts.find((p) => p.dataset.truncatePart === "head")
      const tailPart = parts.find((p) => p.dataset.truncatePart === "tail")
      // Measure at the widths the row gives, with no state of an earlier pass applied. Every
      // decision below comes from the room (the container), never from a width set here, so a
      // pass never undoes itself.
      resetParts(headPart, tailPart)
      if (!headPart || !tailPart) {
        setCollapsed(false)
        setCut(parts.some((p) => p.scrollWidth > p.clientWidth + 1))
        return
      }
      const dots = ellipsisWidth(getComputedStyle(headPart))
      const minHead = textReach(headPart, 3)
      if (dots === undefined || minHead === undefined) {
        setCollapsed(false)
        setCut(parts.some((p) => p.scrollWidth > p.clientWidth + 1))
        closeGap(headPart)
        return
      }
      const mode = middleCut(el.clientWidth, {
        head: headPart.scrollWidth,
        tail: tailPart.scrollWidth,
        minHead: minHead + dots,
        dots,
      })
      setCut(mode !== "none")
      setCollapsed(mode === "collapsed")
      if (mode === "head") closeGap(headPart)
      else if (mode === "collapsed") {
        // The head leaves the line (a screen reader still reads it) and a literal ellipsis takes
        // its place: a browser always draws a line's first character, so a head cut to one
        // character would show a bare letter instead.
        Object.assign(headPart.style, SR_ONLY)
        headPart.dataset.headCollapsed = ""
      } else if (mode === "tail") {
        // The head leaves the line (a screen reader still reads it) and the tail is cut at its
        // start: laid out right to left its overflow is at the start, while its own text stays
        // in reading order inside an isolate.
        Object.assign(headPart.style, SR_ONLY)
        headPart.dataset.headCollapsed = ""
        tailPart.style.direction = "rtl"
        tailPart.dataset.tailCut = ""
        closeTailGap(tailPart, dots)
      }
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
      {collapsed ? (
        <span aria-hidden="true" data-truncate-ellipsis="" className="shrink-0">
          …
        </span>
      ) : null}
      {end ? (
        <span data-truncate-part="tail" className="max-w-full min-w-0 shrink-0 truncate whitespace-pre">
          <bdi dir="ltr">{end}</bdi>
        </span>
      ) : null}
    </span>
  )
}

export { Truncate, splitTail, middleCut }
