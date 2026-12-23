"use client"

import * as React from "react"
import { textsAreWatchedBy } from "../lib/measure-order"
import { overflowPx } from "../lib/text"
import { cn } from "../lib/utils"

// How much of the end a middle cut keeps: the last path segment (from the last `/` or `\`), or a
// number of characters. With no `tail`, a string with a separator keeps its last segment and any
// other string keeps its last 6 characters (enough to tell two IDs apart).
/**
 * A text as [start, end] for a middle cut: the end is the last path segment or `tail` characters;
 * by default the segment, or the last 6 characters where there is no separator.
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

// A path's last segment in three parts: the separator, the stem, and the end a stem cut keeps (the
// extension, `.nsh`, or a trailing separator). A dotfile (`/.env`) and a name with a long or no
// extension have no end: the whole name is the stem.
/**
 * A path's last segment in three parts: the separator, the stem, and the extension or trailing
 * separator.
 */
function splitName(segment: string) {
  const sep = /^[/\\]/.test(segment) ? segment.charAt(0) : ""
  const name = segment.slice(sep.length)
  if (/[/\\]$/.test(name)) return { sep, stem: name.slice(0, -1), end: name.slice(-1) }
  const dot = name.lastIndexOf(".")
  if (dot > 0 && name.length - dot <= 8) return { sep, stem: name.slice(0, dot), end: name.slice(dot) }
  return { sep, stem: name, end: "" }
}

/** A tail that is a path's last segment (it starts at a separator and has a name after it). */
function isPathTail(head: string, tail: string) {
  return head.length > 0 && /^[/\\][^/\\]/.test(tail)
}

const ellipsisWidths = new Map<string, number>()

/** The width of "…" in an element's font, measured once per font on a canvas. */
function ellipsisWidth(style: CSSStyleDeclaration) {
  const font = style.font
  if (!font) return undefined
  let width = ellipsisWidths.get(font)
  if (width === undefined) {
    let context: CanvasRenderingContext2D | null = null
    try {
      context = document.createElement("canvas").getContext?.("2d") ?? null
    } catch {
      context = null
    }
    if (!context) return undefined
    context.font = font
    width = context.measureText("…").width
    ellipsisWidths.set(font, width)
  }
  return width
}

/**
 * A cut head is as wide as the room it is given, but its text ends at a whole character, so up to
 * one character of space is left between the ellipsis and the tail. This is the width (px) that
 * narrows the head to the characters that show plus the ellipsis, so the tail starts right after it.
 */
function gapWidth(head: HTMLElement, force = false) {
  const text = head.firstChild
  if (!(text instanceof Text) || (!force && head.scrollWidth <= head.clientWidth + 1)) return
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
  if (shown > 0 && shown + dots + 0.5 < box.width) return shown + dots + 0.5
}

function closeGap(head: HTMLElement, width: number | undefined) {
  if (width !== undefined) head.style.maxWidth = `${width}px`
}

type CutMode = "none" | "head" | "collapsed" | "tail" | "stem"

// How a middle cut spends the room it has (px), from the parts' natural widths.
//
// A path (`path: true`, the tail is its last segment `/refresh.ts`) has one rule at every width:
//
// - `"none"`: the whole path fits.
// - `"collapsed"`: the ellipsis and the whole file name, `…/refresh.ts`. The head is never shown
//   in part, so a list of paths cut at different widths all reads the same way.
// - `"stem"`: only when `…/name` alone does not fit, the file name keeps its start and its
//   extension and is cut inside its stem (`windows-progr….nsh`). It is never cut at its start.
//
// Any other middle cut (an ID, a numeric `tail`):
//
// - `"head"`: the head is cut with an ellipsis and the tail shows whole (at least `minHead`, the
//   first few characters of the head plus the ellipsis, fits before the tail).
// - `"collapsed"`: the head is only the ellipsis and the tail shows whole: never a head letter
//   without its ellipsis.
// - `"tail"`: the tail alone does not fit; it is cut at its start so its end still shows.
/**
 * Which form a middle cut takes in `room` px, from the parts' natural widths; with `path` the file
 * name goes last.
 */
function middleCut(
  room: number,
  {
    head,
    tail,
    minHead,
    dots,
    path = false,
  }: { head: number; tail: number; minHead: number; dots: number; path?: boolean }
): CutMode {
  if (room + 0.5 >= head + tail) return "none"
  if (path) return room + 0.5 >= dots + tail ? "collapsed" : "stem"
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

// How many characters of an end cut's first two words there are: what it keeps at least (its least
// form, before the row gives way elsewhere), capped at 10ch, whichever is shorter. A command still
// says what ran (`pnpm test…`), a sentence how it starts.
/**
 * How many characters the first two words of a text take: the least an end cut keeps, capped at
 * 10ch by `Truncate`.
 */
function endKeepCount(text: string) {
  return /^\s*\S+(?:\s+\S+)?/.exec(text)?.[0].length ?? text.length
}

/** The width of 10ch in an element's font (ten "0"s), measured once per font on a canvas. */
const chWidths = new Map<string, number>()
function tenCh(style: CSSStyleDeclaration) {
  const font = style.font
  if (!font) return undefined
  let width = chWidths.get(font)
  if (width === undefined) {
    let context: CanvasRenderingContext2D | null = null
    try {
      context = document.createElement("canvas").getContext?.("2d") ?? null
    } catch {
      context = null
    }
    if (!context) return undefined
    context.font = font
    width = context.measureText("0000000000").width
    chWidths.set(font, width)
  }
  return width
}

/** The characters of a file name's stem a stem cut keeps at least, before its ellipsis. */
const STEM_KEEP = 4

/**
 * An element's natural width in fractional px: the extent of its text, whatever box it is laid out
 * in. `scrollWidth` rounds, and a rounded sum can exceed the room the same text fills exactly,
 * which would cut a path that fits.
 */
function naturalWidth(el: HTMLElement) {
  if (typeof document.createRange === "function") {
    const range = document.createRange()
    range.selectNodeContents(el)
    const width = typeof range.getBoundingClientRect === "function" ? range.getBoundingClientRect().width : 0
    if (width > 0) return width
  }
  return el.scrollWidth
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

const NAME_STYLE_KEYS = ["display", "minWidth", "maxWidth", "overflow", "textOverflow", "flexShrink", "position", "width", "height", "clipPath"] as const

function resetParts(el: HTMLElement, head: HTMLElement | undefined, tail: HTMLElement | undefined) {
  if (head) {
    for (const key of ["maxWidth", "minWidth", "position", "width", "height", "overflow", "clipPath"] as const) head.style[key] = ""
    delete head.dataset.headCollapsed
  }
  if (tail) {
    tail.style.direction = ""
    tail.style.maxWidth = ""
    tail.style.flexShrink = ""
    delete tail.dataset.tailCut
    delete tail.dataset.stemCut
    for (const part of tail.querySelectorAll<HTMLElement>("[data-truncate-name], [data-truncate-name] > span")) {
      for (const key of NAME_STYLE_KEYS) part.style[key] = ""
    }
  }
  const spacer = el.querySelector<HTMLElement>(":scope > [data-truncate-spacer]")
  if (spacer) {
    spacer.style.display = "none"
    spacer.style.width = ""
  }
}

/**
 * While the head is off the line, an invisible spacer after the tail keeps claiming the head's
 * width (it gives way before anything else), so the Truncate stays as wide as the room it has.
 * When the row widens its box widens with it and the observer measures again, instead of keeping
 * a cut the row no longer needs.
 */
function holdRoom(el: HTMLElement, width: number) {
  const spacer = el.querySelector<HTMLElement>(":scope > [data-truncate-spacer]")
  if (!spacer || !(width > 0)) return
  Object.assign(spacer.style, { display: "block", width: `${Math.ceil(width)}px`, minWidth: "0", flexShrink: "1000" })
}

/**
 * The least a path shows before its row gives way elsewhere: its file name cut inside the stem,
 * the stem's first characters, the ellipsis and the extension (`sess….ts`). A name too short to
 * cut keeps `…/name`. Unmeasurable (no layout), it is `…/name`.
 */
function pathKeep(tail: HTMLElement, dots: number, tailWidth: number) {
  const whole = dots + tailWidth
  const stem = tail.querySelector<HTMLElement>("[data-truncate-name-part=stem]")
  const end = tail.querySelector<HTMLElement>("[data-truncate-name-part=end]")
  const length = stem?.textContent?.length ?? 0
  if (!stem || length <= STEM_KEEP) return whole
  const start = textReach(stem, STEM_KEEP)
  if (start === undefined || !(start > 0)) return whole
  return Math.min(whole, start + dots + (end ? naturalWidth(end) : 0))
}

/**
 * A path cut inside its file name: the separator leaves the line (a screen reader still reads it),
 * the stem gives way with its own ellipsis, and the extension stays whole after it.
 */
function cutStem(tail: HTMLElement) {
  const name = tail.querySelector<HTMLElement>("[data-truncate-name]")
  if (!name) return
  tail.style.flexShrink = "1"
  tail.dataset.stemCut = ""
  Object.assign(name.style, { display: "flex", minWidth: "0" })
  const sep = name.querySelector<HTMLElement>("[data-truncate-name-part=sep]")
  const stem = name.querySelector<HTMLElement>("[data-truncate-name-part=stem]")
  const end = name.querySelector<HTMLElement>("[data-truncate-name-part=end]")
  if (sep) Object.assign(sep.style, SR_ONLY)
  if (end) end.style.flexShrink = "0"
  if (!stem) return
  Object.assign(stem.style, { minWidth: "0", overflow: "hidden", textOverflow: "ellipsis" })
  // The name alone may just fit where `…/name` did not: it is still cut, so the ellipsis always
  // says a part is missing, and a bare name never reads as a file at the root.
  if (stem.scrollWidth <= stem.clientWidth + 0.5 && stem.clientWidth > 1) stem.style.maxWidth = `${stem.clientWidth - 1}px`
  // Its text ends at a whole character: the extension follows the ellipsis with no gap.
  closeGap(stem, gapWidth(stem, true))
}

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
type Cut = {
  /** Takes the last pass's state off. */
  reset: () => void
  /** Reads what the cut needs and writes nothing; the result writes it. */
  measure: () => (() => void) | undefined
}
const cuts = new Map<HTMLElement, Cut>()

/**
 * All the texts of a pass together: every one is reset, then read, then written. One by one, each
 * cut would have the browser lay the page out again for the next text's widths, once for every
 * path in a long list.
 */
function cutAll(pass: Iterable<Cut | undefined>) {
  const all = [...pass]
  for (const cut of all) cut?.reset()
  for (const write of all.map((cut) => cut?.measure())) write?.()
}

/** The cuts of the texts that are drawn: a hidden one (a closed row) keeps its last state. */
function shownCuts(els: Iterable<Element>) {
  return [...els].filter((el) => el.getClientRects().length > 0).map((el) => cuts.get(el as HTMLElement))
}

let sharedTruncateRO: ResizeObserver | null = null
let sharedTruncateROImpl: typeof ResizeObserver | null = null
let sharedTruncateFontsAttached = false

function onTruncateFonts() {
  cutAll(shownCuts(cuts.keys()))
}

function getSharedTruncateRO(): ResizeObserver | null {
  if (typeof ResizeObserver === "undefined") return null
  if (sharedTruncateROImpl !== ResizeObserver) {
    sharedTruncateRO?.disconnect()
    sharedTruncateROImpl = ResizeObserver
    sharedTruncateRO = new ResizeObserver((entries) => {
      cutAll(shownCuts(entries ? entries.map((entry) => entry.target) : cuts.keys()))
    })
  }
  return sharedTruncateRO
}

function watchTruncates() {
  const ro = getSharedTruncateRO()
  if (ro && !sharedTruncateFontsAttached && typeof document !== "undefined") {
    sharedTruncateFontsAttached = true
    document.fonts?.addEventListener?.("loadingdone", onTruncateFonts)
  }
  return ro
}
textsAreWatchedBy(watchTruncates)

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
  const path = position === "middle" && isPathTail(head, end)
  const name = path ? splitName(end) : undefined
  const [isCut, setCut] = React.useState(false)
  const [collapsed, setCollapsed] = React.useState(false)

  React.useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const partOf = (name: string) =>
      el.querySelector<HTMLElement>(`[data-truncate-part=${name}]`) ?? undefined
    const cut: Cut = {
      // Measure at the widths the row gives, with no state of an earlier pass applied. Every
      // decision below comes from the room (the container), never from a width set here, so a
      // pass never undoes itself.
      reset: () => resetParts(el, partOf("head"), partOf("tail")),
      measure: () => {
        const headPart = partOf("head")
        const tailPart = partOf("tail")
        const parts = [headPart, tailPart].filter((p) => p !== undefined)
        const settle = (mode: string, keep?: string) => {
          setCollapsed(mode === "collapsed")
          setCut(mode !== "none")
          el.dataset.cut = mode
          if (keep !== undefined) el.dataset.keep = keep
        }
        const cutAt = (mode: string) => (parts.some((p) => overflowPx(p) > 0) ? mode : "none")
        if (!headPart || !tailPart) {
          const mode = cutAt("end")
          const only = parts[0]
          if (!only || position !== "end") return () => settle(mode)
          // The least an end cut shows: its first two words or 10ch, whichever is shorter, and the
          // ellipsis; all of it when it is shorter still.
          const style = getComputedStyle(only)
          const dots = ellipsisWidth(style)
          const cap = tenCh(style)
          const whole = naturalWidth(only)
          const words = textReach(only, endKeepCount(children))
          if (dots !== undefined && cap !== undefined && words !== undefined && words > 0 && whole > 0) {
            const keep = String(Math.ceil(Math.min(whole, Math.min(words, cap) + dots)))
            return () => settle(mode, keep)
          }
          return () => {
            settle(mode)
            delete el.dataset.keep
          }
        }
        const dots = ellipsisWidth(getComputedStyle(headPart))
        const minHead = path ? 0 : textReach(headPart, 3)
        if (dots === undefined || minHead === undefined) {
          const mode = cutAt("head")
          const width = gapWidth(headPart)
          return () => {
            settle(mode)
            closeGap(headPart, width)
          }
        }
        const headWidth = naturalWidth(headPart)
        const tailWidth = naturalWidth(tailPart)
        const keep = String(Math.ceil(path ? pathKeep(tailPart, dots, tailWidth) : dots + tailWidth))
        const room = el.getBoundingClientRect().width || el.clientWidth
        const mode = middleCut(room, { head: headWidth, tail: tailWidth, minHead: minHead + dots, dots, path })
        const width = mode === "head" ? gapWidth(headPart) : undefined
        return () => {
          settle(mode, keep)
          if (mode === "none") return
          if (mode === "head") return closeGap(headPart, width)
          // The head leaves the line (a screen reader still reads it).
          Object.assign(headPart.style, SR_ONLY)
          headPart.dataset.headCollapsed = ""
          if (mode === "collapsed") {
            // A literal ellipsis takes its place: a browser always draws a line's first character,
            // so a head cut to one character would show a bare letter instead.
            holdRoom(el, headWidth)
          } else if (mode === "stem") {
            cutStem(tailPart)
            holdRoom(el, headWidth + dots)
          } else {
            // The tail is cut at its start: laid out right to left its overflow is at the start,
            // while its own text stays in reading order inside an isolate.
            tailPart.style.direction = "rtl"
            tailPart.dataset.tailCut = ""
            closeTailGap(tailPart, dots)
            holdRoom(el, headWidth)
          }
        }
      },
    }
    const hasNativeRO =
      typeof ResizeObserver !== "undefined" && String(ResizeObserver).includes("[native code]")
    if (!hasNativeRO) {
      const update = () => {
        if (el.getClientRects().length > 0) cutAll([cut])
      }
      update()
      if (typeof ResizeObserver === "undefined") return
      const observer = new ResizeObserver(update)
      observer.observe(el)
      const fonts = typeof document !== "undefined" ? document.fonts : undefined
      fonts?.addEventListener?.("loadingdone", update)
      return () => {
        observer.disconnect()
        fonts?.removeEventListener?.("loadingdone", update)
      }
    }
    const ro = watchTruncates()
    if (!ro) return
    cuts.set(el, cut)
    ro.observe(el)
    return () => {
      ro.unobserve(el)
      cuts.delete(el)
    }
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
