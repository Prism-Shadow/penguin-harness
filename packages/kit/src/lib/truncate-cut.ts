import { sizeWatch } from "./observe-size"
import { contentWidth, overflowPx } from "./text"

/**
 * A text as [start, end] for a middle cut: the end is the last path segment or `tail` characters;
 * by default the segment, or the last 6 characters where there is no separator.
 */
export function splitTail(text: string, tail: number | "segment" | undefined) {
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
 * A path's last segment in three parts: the separator, the stem, and the extension or trailing
 * separator. A dotfile and a name with a long extension are all stem.
 */
export function splitName(segment: string) {
  const sep = /^[/\\]/.test(segment) ? segment.charAt(0) : ""
  const name = segment.slice(sep.length)
  if (/[/\\]$/.test(name)) return { sep, stem: name.slice(0, -1), end: name.slice(-1) }
  const dot = name.lastIndexOf(".")
  if (dot > 0 && name.length - dot <= 8) return { sep, stem: name.slice(0, dot), end: name.slice(dot) }
  return { sep, stem: name, end: "" }
}

type CutMode = "none" | "head" | "collapsed" | "tail" | "stem"

/**
 * Which form a middle cut takes in `room` px, from the parts' natural widths. A path is whole
 * (`none`), or an ellipsis and its file name (`collapsed`), never a part of its folders, so a list of
 * paths reads the same way; without room for that its name is cut inside its stem (`stem`). Anything
 * else loses its head's end first (`head`), then the head (`collapsed`), then the tail's start (`tail`).
 */
export function middleCut(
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

/**
 * How many characters the first two words of a text take: the least an end cut keeps, capped at
 * 10ch by `Truncate`.
 */
export function endKeepCount(text: string) {
  return /^\s*\S+(?:\s+\S+)?/.exec(text)?.[0].length ?? text.length
}

const inkWidths = new Map<string, number>()

/** The width of `text` in an element's font, measured once on a canvas. */
function inkWidth(el: HTMLElement, text: string) {
  const { font } = getComputedStyle(el)
  const key = `${text}${font}`
  const known = inkWidths.get(key)
  const pen = font && known === undefined ? document.createElement("canvas").getContext("2d") : null
  if (!pen) return known
  pen.font = font
  const { width } = pen.measureText(text)
  inkWidths.set(key, width)
  return width
}

/** How wide a text is drawn between two characters, in parts of a pixel; undefined without a layout. */
function drawnWidth(node: Node | null | undefined, from = 0, to = Infinity) {
  if (!(node instanceof Text)) return undefined
  const range = document.createRange()
  range.setStart(node, from)
  range.setEnd(node, Math.min(to, node.length))
  return range.getBoundingClientRect?.().width
}

/** An element's natural width. `scrollWidth` rounds, which would cut a path that just fits. */
const naturalWidth = (el: HTMLElement) => contentWidth(el) || el.scrollWidth

/**
 * A cut text ends at a whole character, so up to one character of space is left at its ellipsis.
 * This is the width that leaves none, or undefined where none is left. `atStart`: it is cut there.
 */
function snugWidth(box: HTMLElement, text: Node | null | undefined, atStart = false) {
  const dots = inkWidth(box, "…")
  if (!(text instanceof Text) || dots === undefined) return undefined
  const { width } = box.getBoundingClientRect()
  const reach = (count: number) =>
    atStart ? drawnWidth(text, text.length - count) : drawnWidth(text, 0, count)
  let shown = 0
  let high = text.length
  while (shown < high) {
    const mid = Math.ceil((shown + high) / 2)
    if (reach(mid)! <= width - dots) shown = mid
    else high = mid - 1
  }
  // Half a pixel of slack, so rounding never costs the last character.
  const snug = shown && reach(shown)! + dots + 0.5
  return snug && snug < width ? snug : undefined
}

function narrow(el: HTMLElement, width: number | undefined) {
  if (width !== undefined) el.style.maxWidth = `${width}px`
}

/** Off the line; a screen reader still reads it. */
const SR_ONLY = { position: "absolute", width: "1px", height: "1px", overflow: "hidden", clipPath: "inset(50%)" }

const inside = (el: HTMLElement, selector: string) => el.querySelector<HTMLElement>(selector)
const spacerOf = (el: HTMLElement) => inside(el, ":scope > [data-truncate-spacer]")
const nameOf = (tail: HTMLElement) => ({
  name: inside(tail, "[data-truncate-name]"),
  sep: inside(tail, "[data-truncate-name-part=sep]"),
  stem: inside(tail, "[data-truncate-name-part=stem]"),
  end: inside(tail, "[data-truncate-name-part=end]"),
})

/**
 * While the head is off the line, an invisible spacer keeps claiming its width (it gives way before
 * anything else): the text widens with its row and is measured again.
 */
function holdRoom(el: HTMLElement, width: number) {
  if (width > 0)
    Object.assign(spacerOf(el)?.style ?? {}, { display: "block", width: `${Math.ceil(width)}px`, minWidth: "0", flexShrink: "1000" })
}

/** The characters of a file name's stem a cut keeps at least, before its ellipsis. */
const STEM_KEEP = 4

/** The least a path shows: `sess….ts`, or `…/name` where the name is too short to be cut. */
function pathKeep(tail: HTMLElement, dots: number, tailWidth: number) {
  const { stem, end } = nameOf(tail)
  const whole = dots + tailWidth
  const text = stem?.firstChild
  const start = text instanceof Text && text.length > STEM_KEEP && drawnWidth(text, 0, STEM_KEEP)
  return start ? Math.min(whole, start + dots + (end ? naturalWidth(end) : 0)) : whole
}

/** A path cut inside its file name: the stem gives way with its own ellipsis, the extension stays. */
function cutStem(tail: HTMLElement) {
  const { name, sep, stem, end } = nameOf(tail)
  if (!name || !stem) return
  tail.style.flexShrink = "1"
  tail.dataset.stemCut = ""
  Object.assign(name.style, { display: "flex", minWidth: "0" })
  if (sep) Object.assign(sep.style, SR_ONLY)
  if (end) end.style.flexShrink = "0"
  Object.assign(stem.style, { minWidth: "0", overflow: "hidden", textOverflow: "ellipsis" })
  // The name alone may just fit where `…/name` did not: it is still cut, or it would read as a file at
  // the root.
  if (stem.scrollWidth <= stem.clientWidth + 0.5 && stem.clientWidth > 1) narrow(stem, stem.clientWidth - 1)
  narrow(stem, snugWidth(stem, stem.firstChild))
}

export type Cut = {
  /** Takes the last pass's state off. */
  reset: () => void
  /** Reads what the cut needs and writes nothing; the result writes it. */
  measure: () => () => void
}

/**
 * How a Truncate is cut. It measures at the widths the row gives, with no state of an earlier pass
 * applied, so a pass never undoes itself. `onCut` hears the form it takes.
 */
export function cutOf(
  el: HTMLElement,
  { text, isEnd, isPath }: { text: string; isEnd: boolean; isPath: boolean },
  onCut: (mode: string) => void
): Cut {
  const headOf = () => inside(el, "[data-truncate-part=head]")
  const tailOf = () => inside(el, "[data-truncate-part=tail]")
  const settle = (mode: string, keep?: number) => {
    onCut(mode)
    el.dataset.cut = mode
    if (keep !== undefined) el.dataset.keep = String(Math.ceil(keep))
  }
  const measureEnd = (only: HTMLElement | null) => {
    const mode = only && overflowPx(only) > 0 ? "end" : "none"
    if (!only || !isEnd) return () => settle(mode)
    const dots = inkWidth(only, "…")
    const cap = inkWidth(only, "0000000000")
    const words = drawnWidth(only.firstChild, 0, endKeepCount(text))
    const keep = dots && cap && words ? Math.min(naturalWidth(only), Math.min(words, cap) + dots) : undefined
    return () => {
      settle(mode, keep)
      if (keep === undefined) delete el.dataset.keep
    }
  }
  return {
    reset() {
      const [head, tail] = [headOf(), tailOf()]
      for (const part of [head, tail, ...(tail?.querySelectorAll<HTMLElement>("[data-truncate-name], [data-truncate-name] > span") ?? [])])
        part?.removeAttribute("style")
      delete head?.dataset.headCollapsed
      delete tail?.dataset.tailCut
      delete tail?.dataset.stemCut
      const spacer = spacerOf(el)
      if (spacer?.style.width) spacer.setAttribute("style", "display:none")
    },
    measure() {
      const [head, tail] = [headOf(), tailOf()]
      if (!head || !tail) return measureEnd(head ?? tail)
      const dots = inkWidth(head, "…")
      const minHead = isPath ? 0 : drawnWidth(head.firstChild, 0, 3)
      if (dots === undefined || minHead === undefined) {
        const mode = [head, tail].some((part) => overflowPx(part) > 0) ? "head" : "none"
        return () => settle(mode)
      }
      const headWidth = naturalWidth(head)
      const tailWidth = naturalWidth(tail)
      const room = el.getBoundingClientRect().width || el.clientWidth
      const mode = middleCut(room, { head: headWidth, tail: tailWidth, minHead: minHead + dots, dots, path: isPath })
      const width = mode === "head" && head.scrollWidth > head.clientWidth + 1 ? snugWidth(head, head.firstChild) : undefined
      const keep = isPath ? pathKeep(tail, dots, tailWidth) : dots + tailWidth
      return () => {
        settle(mode, keep)
        if (mode === "none") return
        if (mode === "head") return narrow(head, width)
        // A literal ellipsis takes the head's place: a browser always draws a line's first character, so
        // a head cut to one character would show a bare letter instead.
        Object.assign(head.style, SR_ONLY)
        head.dataset.headCollapsed = ""
        if (mode === "stem") cutStem(tail)
        else if (mode === "tail") {
          // Laid out right to left its overflow is at the start, while its own text stays in reading
          // order inside an isolate.
          tail.style.direction = "rtl"
          tail.dataset.tailCut = ""
          narrow(tail, snugWidth(tail, tail.firstElementChild?.firstChild, true))
        }
        holdRoom(el, headWidth + (mode === "stem" ? dots : 0))
      }
    },
  }
}

const cuts = new Map<HTMLElement, Cut>()

/** The texts that are watched. A hidden one (a closed row) keeps its last state. */
export const textSizes = sizeWatch((els) => {
  const all = els.filter((el) => el.getClientRects().length > 0).map((el) => cuts.get(el))
  for (const cut of all) cut?.reset()
  for (const write of all.map((cut) => cut?.measure())) write?.()
}, true)

/** Keeps the text in `el` cut to the room it has. Returns the way to stop. */
export function keepCut(el: HTMLElement, cut: Cut) {
  cuts.set(el, cut)
  const stop = textSizes.watch(el)
  return () => {
    stop()
    cuts.delete(el)
  }
}
