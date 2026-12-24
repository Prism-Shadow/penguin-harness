import * as React from "react"
import { hasNativeRO } from "./env"

// The plain text of `children` when it is only strings and numbers, for a `title`; otherwise undefined.
export function textOf(children: React.ReactNode): string | undefined {
  const parts = React.Children.toArray(children)
  if (parts.length === 0) return undefined
  if (!parts.every((p) => typeof p === "string" || typeof p === "number")) return undefined
  const text = parts.join("").trim()
  return text || undefined
}

// One run of label text that ends in an ellipsis. While it is cut, it carries its full text as a
// `title` (api-spec 7.2); a run that fits has no title, so hovering it repeats nothing.
function TruncatedText({
  className,
  children,
  titled,
  lines,
}: {
  className: string
  children: string
  titled: boolean
  lines: boolean
}) {
  const ref = useOverflowTitle<HTMLSpanElement>({ enabled: titled, lines })
  return (
    <span ref={ref} className={className}>
      {children}
    </span>
  )
}

// Wraps each run of text children in a truncating span that, while the run is cut, carries it as
// its `title`, so a label that ends in an ellipsis still exposes its full text (api-spec 7.2).
// Elements pass through. Pass `titled: false` when the part already has a caller's `title`: the
// inner span's would hide it; `lines: true` when `className` cuts after some lines, not after one.
export function truncateText(
  children: React.ReactNode,
  className = "min-w-0 truncate",
  { titled = true, lines = false }: { titled?: boolean; lines?: boolean } = {}
) {
  const out: React.ReactNode[] = []
  let run: (string | number)[] = []
  const flush = () => {
    const text = run.join("")
    run = []
    if (text.trim() === "") return
    out.push(
      <TruncatedText key={`text-${out.length}`} className={className} titled={titled} lines={lines}>
        {text}
      </TruncatedText>
    )
  }
  // toArray drops null/boolean children and keys the elements, so the result renders as a list.
  for (const child of React.Children.toArray(children)) {
    if (typeof child === "string" || typeof child === "number") run.push(child)
    else {
      flush()
      out.push(child)
    }
  }
  flush()
  return out
}

// How far the one line in `el` runs past its room, in px; 0 when it fits. A browser draws the
// ellipsis for any fraction of a pixel, while `scrollWidth` and `clientWidth` are whole ones: a
// text 1.3px too long reads there as 1px over, or as none. So a difference that small is measured
// on the text itself.
export function overflowPx(el: HTMLElement): number {
  const whole = el.scrollWidth - el.clientWidth
  if (whole > 1) return whole
  if (whole < 0 || !el.firstChild || typeof document.createRange !== "function") return 0
  const range = document.createRange()
  if (typeof range.getBoundingClientRect !== "function") return 0
  range.selectNodeContents(el)
  const style = getComputedStyle(el)
  const edges = [style.paddingLeft, style.paddingRight, style.borderLeftWidth, style.borderRightWidth]
  const room = el.getBoundingClientRect().width - edges.reduce((sum, edge) => sum + (parseFloat(edge) || 0), 0)
  const over = range.getBoundingClientRect().width - room
  // Layout counts in 64ths of a pixel, so less than two of them is the same width.
  return over > 1 / 32 ? over : 0
}

// A ref for an element whose text may end in an ellipsis: while it (or, with `deep`, a descendant
// span) overflows, the element carries the cut text as its `title` (api-spec 7.2). Re-checks on
// resize and on text changes.
//
// A caller's own `title` always wins: pass it as `title` and the hook leaves the attribute alone.
// With `enabled: false` (for example while a tooltip already carries the label) it sets nothing; a
// function that stays the same between renders is asked at each check.
// It only ever removes a title it set itself. With `lines`, a line clamp that cuts the text
// counts as overflow too.
type OverflowEnabled = boolean | (() => boolean)
type OverflowEntry = { deep: boolean; lines: boolean; enabled: OverflowEnabled; owned: string | null }
const overflowTargets = new WeakMap<HTMLElement, OverflowEntry>()
let overflowListening = false

// Text that the `shimmer` class can pass its light over. Without the class it has no box.
export function ShimmerText({ children }: { children?: React.ReactNode }) {
  return (
    <span data-shimmer="band">
      <span data-shimmer="text">{children}</span>
    </span>
  )
}

// The box that cuts `el`'s text: its own, or the one of the text under a running shimmer.
export function textBox(el: HTMLElement) {
  const text = el.querySelector<HTMLElement>(":scope > [data-shimmer] > [data-shimmer]")
  return text && text.offsetWidth > 0 ? text : el
}

function checkOverflow(el: HTMLElement, entry: OverflowEntry) {
  const cut = (node: HTMLElement) =>
    overflowPx(node) > 0 ||
    (entry.lines && node.scrollHeight > node.clientHeight + 1)
  const on = typeof entry.enabled === "function" ? entry.enabled() : entry.enabled
  const over = !on
    ? undefined
    : cut(textBox(el))
      ? el
      : entry.deep
        ? Array.from(el.querySelectorAll("span")).find(cut)
        : undefined
  const text = over?.textContent?.trim()
  if (text) {
    if (el.title !== text) el.title = text
    entry.owned = text
  } else if (entry.owned != null) {
    if (el.getAttribute("title") === entry.owned) el.removeAttribute("title")
    entry.owned = null
  }
}

const overflowPending = new Set<HTMLElement>()
let overflowRaf = 0

function flushOverflowTarget(target: HTMLElement | null) {
  let node = target
  while (node) {
    const entry = overflowTargets.get(node)
    if (entry) checkOverflow(node, entry)
    node = node.parentElement
  }
}

function onOverflowCheck(event: Event) {
  const target = event.target instanceof HTMLElement ? event.target : null
  if (!target) return
  if (!hasNativeRO()) {
    flushOverflowTarget(target)
    return
  }
  overflowPending.add(target)
  if (overflowRaf) return
  overflowRaf = requestAnimationFrame(() => {
    overflowRaf = 0
    const batch = Array.from(overflowPending)
    overflowPending.clear()
    for (const next of batch) {
      if (next.isConnected) flushOverflowTarget(next)
    }
  })
}

function ensureOverflowListeners() {
  if (overflowListening || typeof document === "undefined") return
  overflowListening = true
  document.addEventListener("pointerover", onOverflowCheck, { capture: true, passive: true })
  document.addEventListener("focusin", onOverflowCheck, { capture: true, passive: true })
}

export function useOverflowTitle<T extends HTMLElement>({
  deep = false,
  enabled = true,
  lines = false,
  title,
}: { deep?: boolean; enabled?: OverflowEnabled; lines?: boolean; title?: string } = {}) {
  const ref = React.useRef<T>(null)
  const active = enabled !== false && title == null
  React.useEffect(() => {
    const el = ref.current
    if (!el || !active) return
    ensureOverflowListeners()
    const entry: OverflowEntry = { deep, lines, enabled, owned: null }
    overflowTargets.set(el, entry)
    return () => {
      overflowTargets.delete(el)
      if (entry.owned != null && el.getAttribute("title") === entry.owned) el.removeAttribute("title")
    }
  }, [deep, lines, enabled, active])
  return ref
}

// Combines refs into one callback ref that stays the same while the refs do.
export function useComposedRefs<T>(...refs: (React.Ref<T> | undefined)[]) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return React.useCallback(composeRefs(...refs), refs)
}

// Combines refs into one callback ref.
function composeRefs<T>(...refs: (React.Ref<T> | undefined)[]) {
  return (node: T | null) => {
    for (const ref of refs) {
      if (typeof ref === "function") ref(node)
      else if (ref) (ref as React.RefObject<T | null>).current = node
    }
  }
}
