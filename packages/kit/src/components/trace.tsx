import { ChevronRightIcon } from "lucide-react"
import * as React from "react"
import { hasChildElement, incrementFlag, useAncestorFlag } from "../lib/dom-flag"
import { type HeldLine, readPress, useHeldLine } from "../lib/held-line"
import { sizeWatch } from "../lib/observe-size"
import { contentWidth, rangeOf, ShimmerText, textBox, useComposedRefs, useOverflowTitle } from "../lib/text"
import { textSizes } from "../lib/truncate-cut"
import { cn } from "../lib/utils"

import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "./collapsible"
import { Truncate } from "./truncate"
import { part } from "../lib/part"

const Trace = part("div", "pk-trace", "flex w-full min-w-0 flex-col [&>[data-has-trace-line]]:flex [&>[data-has-trace-line]]:w-full [&>[data-has-trace-line]]:min-w-0 [&>[data-has-trace-line]]:text-left [&>[data-has-trace-line]]:outline-none")

/** Below this row width (px) an end-cut target keeps its least form and the meta wraps instead. */
const META_WRAP_BELOW = 240

/**
 * Whether a row's meta takes a second line: the parts that never give way (`fixed`, their widths), the
 * gaps and the part that gives way at its least form (`keep`) are wider than the line (`room`).
 */
function metaWraps({
  room,
  gap,
  fixed,
  keep,
  endCut = false,
}: {
  room: number
  gap: number
  fixed: number[]
  keep: number
  endCut?: boolean
}) {
  const least = endCut && room >= META_WRAP_BELOW ? 0 : keep
  return fixed.reduce((sum, width) => sum + width + gap, least) > room + 0.5
}

/** The width of an element's words, those alone also under a running shimmer's far wider light. */
const wordsWidth = (el: HTMLElement) => contentWidth(textBox(el)) || el.scrollWidth

const standsInRow = (el: Element) => el.getClientRects().length > 0 && getComputedStyle(el).position !== "absolute"

// The room the parts of `el` take beside each other, whatever the width of its own box. A range over
// all of it would count words for a screen reader too, which stand outside the row at full length.
function partsExtent(el: HTMLElement) {
  const boxes = [...el.childNodes].flatMap((part) => {
    if (part instanceof HTMLElement) return standsInRow(part) ? [part.getBoundingClientRect()] : []
    const box = part.textContent?.trim() && rangeOf(part).getBoundingClientRect?.()
    return box ? [box] : []
  })
  const width = Math.max(...boxes.map((box) => box.right)) - Math.min(...boxes.map((box) => box.left))
  return width > 0 ? width : wordsWidth(el)
}

/**
 * The group of rows (a turn's work) this line is the head of, whose title is never cut for its
 * meta. A row in the group's body is not its head, also when the row's own box is no
 * `trace-collapsible` (a Tool): it would write its second line on the group and restyle every row.
 */
function groupHeadedBy(line: HTMLElement) {
  const head = line.parentElement?.closest(".pk-trace-collapsible-trigger, [data-sticky-head]")
  // By class: an app may name its slots itself.
  const around = head?.closest<HTMLElement>(".pk-trace-collapsible, .pk-trace-collapsible-content")
  return around?.dataset.variant === "group" ? around : null
}

/**
 * What a row's flags say, read before anything is written. One line while it can: the target gives way
 * first, a path down to its least form (its Truncate's `data-keep`), an end-cut one to nothing in a row
 * of 240px or more; the title and the meta stay whole. When that does not fit, the meta takes a second
 * line under the target (`data-meta-wrap`). A group's head has no target: its meta yields before its
 * title is cut. No width compared depends on the cut or wrapped state, so the answer can't swing.
 */
function readMetaWrap(line: HTMLElement) {
  const target = line.querySelector<HTMLElement>(":scope > .pk-trace-target")
  const meta = line.querySelector<HTMLElement>(":scope > .pk-trace-meta")
  const first = line.firstElementChild
  const hasLeadIcon = !!first?.matches('.pk-trace-icon, :has(> [data-slot="trace-icon"])')
  const group = groupHeadedBy(line)
  const found = { line, hasTarget: !!target, hasMeta: !!meta, hasLeadIcon, wrap: false, group }
  const yielding = target ?? (meta && group && line.querySelector<HTMLElement>(":scope > .pk-trace-title"))
  if (!yielding || !meta) return found
  const cut = target?.querySelector<HTMLElement>("[data-slot=truncate]")
  const keep = target ? Number(cut?.dataset.keep) : wordsWidth(yielding)
  if (!(keep > 0)) return found
  const gap = Number.parseFloat(getComputedStyle(line).columnGap) || 0
  // On a line of its own the meta's box is as wide as the row: what it takes beside the title is its
  // parts and the padding it has there, half a gap.
  const wrapped = line.hasAttribute("data-meta-wrap")
  const rest = [...line.children].filter((child) => child !== yielding && standsInRow(child))
  const fixed = rest.map((child) =>
    wrapped && child === meta ? partsExtent(meta) + gap / 2 : child.getBoundingClientRect().width
  )
  const endCut = cut?.dataset.position === "end"
  return { ...found, wrap: metaWraps({ room: line.clientWidth, gap, fixed, keep, endCut }) }
}

/** Sets a presence flag, touching the element only when it changes. */
function setFlag(el: HTMLElement | null, name: string, on: boolean) {
  if (el && el.hasAttribute(name) !== on) el.toggleAttribute(name, on)
}

// A second line stays while it is measured: without it the page would be shorter for a moment, and the
// browser would pull a view at its end up.
const lineSizes = sizeWatch((lines) => {
  const shown = lines.filter((line) => line.isConnected && line.getClientRects().length > 0)
  for (const { line, hasTarget, hasMeta, hasLeadIcon, wrap, group } of shown.map(readMetaWrap)) {
    setFlag(line, "data-has-target", hasTarget)
    setFlag(line, "data-has-meta", hasMeta)
    setFlag(line, "data-has-lead-icon", hasLeadIcon)
    setFlag(line, "data-meta-wrap", wrap)
    setFlag(group, "data-head-meta-wrap", wrap)
  }
}, true)

// A time that arrives, or a text that changes, leaves the line's own box as it was.
let lineTexts: MutationObserver | undefined

function useMetaWrap(ref: React.RefObject<HTMLSpanElement | null>, hasTarget: boolean, hasMeta: boolean) {
  // A layout effect: the observer then answers before the line is first painted.
  React.useLayoutEffect(() => {
    const line = ref.current
    if (!line) return
    // A line decides by the width that its text publishes, so the texts are measured first.
    textSizes.start()
    lineTexts ??= new MutationObserver((records) => {
      const changed = records.map(({ target }) =>
        (target instanceof Element ? target : target.parentElement)?.closest(".pk-trace-line")
      )
      for (const owner of new Set(changed)) if (owner) lineSizes.again(owner)
    })
    lineTexts.observe(line, { childList: true, characterData: true, subtree: true })
    return lineSizes.watch(line)
  }, [ref, hasTarget, hasMeta])
}

/**
 * One row of work, the full width of its list, with a fixed anatomy:
 * `TraceIcon`, `TraceTitle` (what was done, a word or two), `TraceTarget` (what it was done to: a
 * path, a command, a query; it takes the free space and is the part that truncates) and
 * `TraceMeta` (a duration, a count, `+12 −3`; at the row's end, never cut). Every row of a list
 * is set alike (14px, regular, muted): a failed row is told by its mark and its word. The row stays
 * on one line while the target's least form fits beside the title and the meta (an end-cut target
 * has none in a row of 240px or more); below that the meta moves under the target
 * (`data-meta-wrap`), and a trailing mark stays at the end of the first line.
 */
function TraceLine({
  className,
  status,
  children,
  ref,
  ...props
}: React.ComponentProps<"span"> & {
  status?: "running" | "error" | "pending"
}) {
  const lineRef = React.useRef<HTMLSpanElement>(null)
  const composedRef = useComposedRefs(lineRef, ref)
  const hasTarget = hasChildElement(children, (el) => el.type === TraceTarget)
  const hasMeta = hasChildElement(children, (el) => el.type === TraceMeta)
  React.useLayoutEffect(() => {
    const parent = lineRef.current?.parentElement
    if (!parent || parent.parentElement?.getAttribute("data-slot") !== "trace") return
    return incrementFlag(parent, "data-has-trace-line")
  }, [])
  useMetaWrap(lineRef, hasTarget, hasMeta)
  return (
    <span
      ref={composedRef}
      data-slot="trace-line"
      data-status={status}
      data-has-target={hasTarget ? "" : undefined}
      data-has-meta={hasMeta ? "" : undefined}
      className={cn(
        "pk-trace-line flex w-full min-w-0 text-muted-foreground transition-colors in-[a]:cursor-pointer in-pointed:text-foreground data-[status=error]:*:data-[slot=trace-icon]:text-destructive data-[status=pending]:*:data-[slot=trace-icon]:opacity-60 data-[status=running]:*:[.pk-trace-title]:shimmer",
        className
      )}
      {...props}
    >
      {children}
    </span>
  )
}

/** The inks of the colors for kinds, spelled out so their utilities are generated. */
const traceKindInk = {
  1: "text-kind-1",
  2: "text-kind-2",
  3: "text-kind-3",
  4: "text-kind-4",
  5: "text-kind-5",
  6: "text-kind-6",
  7: "text-kind-7",
} as const

/**
 * The mark at a line's start or end. `kind` draws it in one of the colors for kinds
 * (`kind-1`…`kind-7`), for rows a chart or a legend beside them names in the same color. An error
 * keeps its own color.
 */
function TraceIcon({
  className,
  kind,
  ref,
  ...props
}: React.ComponentProps<"span"> & { kind?: keyof typeof traceKindInk }) {
  const localRef = React.useRef<HTMLSpanElement>(null)
  const composedRef = useComposedRefs(localRef, ref)
  React.useLayoutEffect(() => {
    const parent = localRef.current?.parentElement
    if (!parent) return
    const slot = parent.getAttribute("data-slot")
    if (slot?.startsWith("trace-")) return
    if (parent.parentElement?.getAttribute("data-slot") !== "trace-line") return
    return incrementFlag(parent, "data-trace-icon-wrap")
  }, [])
  return (
    <span
      ref={composedRef}
      data-slot="trace-icon"
      aria-hidden="true"
      className={cn(
        "pk-trace-icon flex shrink-0 items-center justify-center [&_svg]:pointer-events-none",
        kind && traceKindInk[kind],
        className
      )}
      {...props}
    />
  )
}

function TraceTitle({ className, ref, children, ...props }: React.ComponentProps<"span">) {
  const titleRef = useOverflowTitle<HTMLSpanElement>({ title: props.title })
  const composedRef = useComposedRefs(titleRef, ref)
  return (
    <span
      ref={composedRef}
      data-slot="trace-title"
      className={cn(
        "pk-trace-title min-w-0",
        className
      )}
      {...props}
    >
      <ShimmerText>{children}</ShimmerText>
    </span>
  )
}

/**
 * What the row acted on, after the title: a path, a command, a query, or a short description.
 * It takes the row's free space and is the part that gives way. `code` sets it in the code face.
 * A code target that is a path (no space, a `/` or `\`) is cut in the middle, so the file name at
 * its end survives: it shows whole or as `…/refresh.ts`, and only when that does not fit is the
 * name cut inside its stem with its extension kept (`refresh.te….ts`). An identifier, a pattern,
 * a command and any other target are cut at the end, so they read in order (`cache_con…`,
 * `curl -T .env pas…`). A path is cut only down to its least form (its stem keeps its first 4
 * characters): below that the row's meta moves to a second line instead. An end-cut target gives
 * way first and the meta wraps only in a row narrower than about 240px.
 * `position` overrides where the cut goes. The full text is the title while it is cut. Pass a
 * plain string to get the cut; other children are cut at the end.
 */
/** How many characters a middle cut keeps at the end of a target: its last path segment. */
function targetTail(text: string) {
  const slash = Math.max(text.lastIndexOf("/", text.length - 2), text.lastIndexOf("\\", text.length - 2))
  return slash > 0 ? text.length - slash : undefined
}

function TraceTarget({
  className,
  children,
  code = false,
  position,
  title,
  ...props
}: React.ComponentProps<"span"> & {
  code?: boolean
  position?: "end" | "middle"
}) {
  return (
    <span
      data-slot="trace-target"
      data-code={code || undefined}
      className={cn("pk-trace-target flex min-w-0 flex-1", code && "font-mono", className)}
      {...props}
    >
      {typeof children === "string" ? (
        <Truncate position={position ?? (code && !/\s/.test(children.trim()) && targetTail(children) !== undefined ? "middle" : "end")} tail={targetTail(children)} title={title}>
          {children}
        </Truncate>
      ) : (
        <span className="min-w-0 truncate" title={title}>
          {children}
        </span>
      )}
    </span>
  )
}

/**
 * The row's trailing figures: a duration, a count, `+12 −3`, "1 failed". It sits at the row's end
 * in tabular figures and never shrinks, so the figures of a list form one column.
 */
const TraceMeta = part("span", "pk-trace-meta", "ms-auto flex shrink-0 items-center whitespace-nowrap tabular-nums")

/** A short muted fact right after the title. Figures that should line up go in `TraceMeta`. */
const TraceDescription = part("span", "pk-trace-description", "shrink-0 text-muted-foreground tabular-nums")

type TraceCollapsibleContextValue = {
  sticky: boolean
  /** False once the collapsible has mounted with no content part: its line is then not a button. */
  disclosing: boolean
  registerContent: () => () => void
  /** What keeps the line in its place while a press on it closes the row. */
  line: HeldLine
}

const TraceCollapsibleContext = React.createContext<TraceCollapsibleContextValue>({
  sticky: false,
  disclosing: true,
  registerContent: () => () => {},
  line: { open: false, body: { current: null }, press: { current: null } },
})

/** True inside a row that wraps the trigger (a header with actions): the row is the sticky head. */
const TraceHeadRowContext = React.createContext(false)

/**
 * The props of the element that sticks: the trigger, or the row a header puts around it. Inside a
 * MessageScroller an open collapsible's head stays at the top of the scroller while its body
 * scrolls under it, and lets go when the body ends.
 */
function useTraceStickyHead() {
  const { sticky } = React.useContext(TraceCollapsibleContext)
  return sticky ? { "data-sticky-head": "" } : {}
}

/**
 * A row that opens. `variant="group"` marks the head of a group of rows (a turn's work): its
 * title is medium, and the open rows under it stick beneath it. `sticky={false}` keeps the head
 * from sticking inside a MessageScroller. With no content part inside, the line is plain text:
 * no chevron, not a button.
 */
function TraceCollapsible({
  className,
  variant = "default",
  sticky = true,
  ref,
  onOpenChange,
  ...props
}: Omit<React.ComponentProps<typeof Collapsible>, "open"> & {
  variant?: "default" | "group"
  sticky?: boolean
} & (
    | { open?: undefined }
    | {
        open: boolean
        onOpenChange: NonNullable<
          React.ComponentProps<typeof Collapsible>["onOpenChange"]
        >
      }
  )) {
  const [disclosing, setDisclosing] = React.useState(true)
  // Counted beside the state: a transcript mounts these by the dozen, and one that has its content
  // must not ask for another render of the page before the paint.
  const contents = React.useRef({ count: 0, settled: false, disclosing: true })
  const count = React.useCallback((by: number) => {
    const now = contents.current
    now.count += by
    if (!now.settled || now.disclosing === now.count > 0) return
    now.disclosing = now.count > 0
    setDisclosing(now.disclosing)
  }, [])
  const registerContent = React.useCallback(() => {
    count(1)
    return () => count(-1)
  }, [count])
  // Children's layout effects run first, so by now every content part has registered. A page that is
  // put away takes them all back, this one before its children's: nothing changes for that.
  React.useLayoutEffect(() => {
    const now = contents.current
    now.settled = true
    count(0)
    return () => {
      now.settled = false
    }
  }, [count])
  const localRef = React.useRef<HTMLDivElement>(null)
  const composedRef = useComposedRefs(localRef, ref)
  useAncestorFlag(localRef, "parent", "data-has-disclosing-trace", disclosing)
  useAncestorFlag(
    localRef,
    '[data-slot="trace"], [data-slot="trace-collapsible-content-inner"]',
    "data-has-disclosing-trace",
    disclosing,
  )
  const [ownOpen, setOwnOpen] = React.useState(props.defaultOpen ?? false)
  const open = props.open ?? ownOpen
  const body = React.useRef<HTMLDivElement>(null)
  const press: HeldLine["press"] = React.useRef(null)
  const change: React.ComponentProps<typeof Collapsible>["onOpenChange"] = (next, details) => {
    press.current = next ? null : readPress(localRef.current, body.current)
    // A press that closes nothing (a caller that keeps the row open) leaves nothing behind.
    if (!next) requestAnimationFrame(() => (press.current = null))
    setOwnOpen(next)
    onOpenChange?.(next, details)
  }
  const context = React.useMemo(
    () => ({ sticky, disclosing, registerContent, line: { open, body, press } }),
    [sticky, disclosing, registerContent, open]
  )
  return (
    <TraceCollapsibleContext.Provider value={context}>
      <Collapsible
        ref={composedRef}
        data-slot="trace-collapsible"
        data-variant={variant}
        data-sticky={sticky || undefined}
        className={cn(
          "pk-trace-collapsible flex w-full min-w-0 flex-col",
          className
        )}
        {...props}
        onOpenChange={change}
      />
    </TraceCollapsibleContext.Provider>
  )
}

function TraceCollapsibleTrigger({
  className,
  children,
  matched = false,
  ...props
}: React.ComponentProps<typeof CollapsibleTrigger> & {
  /** Lit from elsewhere, as its bar on a timeline is under the pointer: the row takes the hover's ground. */
  matched?: boolean
}) {
  const { disclosing } = React.useContext(TraceCollapsibleContext)
  const inRow = React.useContext(TraceHeadRowContext)
  const head = useTraceStickyHead()
  const classes = cn(
    "pk-trace-collapsible-trigger group/trace-collapsible-trigger flex w-full min-w-0 text-left text-muted-foreground transition-colors",
    disclosing && "pointed:text-foreground",
    matched && "bg-accent text-accent-foreground",
    className
  )
  if (!disclosing) {
    // Nothing to open: the line is text, with no chevron and no button semantics.
    const { render: _render, nativeButton: _nativeButton, disabled: _disabled, ...rest } = props
    return (
      <div
        data-slot="trace-collapsible-trigger"
        data-static=""
        data-matched={matched || undefined}
        className={classes}
        {...(rest as React.ComponentProps<"div">)}
      >
        {children}
      </div>
    )
  }
  return (
    <CollapsibleTrigger
      data-slot="trace-collapsible-trigger"
      data-matched={matched || undefined}
      className={classes}
      {...(inRow ? {} : head)}
      {...props}
    >
      {children}
      <TraceIcon data-slot="trace-chevron" className="motion-chevron group-aria-expanded/trace-collapsible-trigger:rotate-90">
        <ChevronRightIcon />
      </TraceIcon>
    </CollapsibleTrigger>
  )
}

function TraceCollapsibleContent({
  className,
  children,
  ...props
}: React.ComponentProps<typeof CollapsibleContent>) {
  const { registerContent } = React.useContext(TraceCollapsibleContext)
  React.useLayoutEffect(() => registerContent(), [registerContent])
  return (
    <CollapsibleContent
      data-slot="trace-collapsible-content"
      className="pk-trace-collapsible-content min-w-0"
      {...props}
    >
      <TraceCollapsibleBody className={className}>{children}</TraceCollapsibleBody>
    </CollapsibleContent>
  )
}

/** The body's own box, below the collapsible's part: its layout effects run before that part measures. */
function TraceCollapsibleBody({ className, children }: Pick<React.ComponentProps<typeof CollapsibleContent>, "className" | "children">) {
  const { line } = React.useContext(TraceCollapsibleContext)
  useHeldLine(line)
  return (
    <div
      ref={line.body}
      data-slot="trace-collapsible-content-inner"
      className={cn(
        "pk-trace-collapsible-content-inner min-w-0 wrap-break-word text-muted-foreground",
        className
      )}
    >
      {children}
    </div>
  )
}

export {
  Trace,
  TraceLine,
  TraceIcon,
  TraceTitle,
  TraceTarget,
  TraceMeta,
  TraceDescription,
  TraceCollapsible,
  TraceCollapsibleTrigger,
  TraceCollapsibleContent,
  TraceHeadRowContext,
  useTraceStickyHead,
  metaWraps,
}
