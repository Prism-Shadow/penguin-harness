import * as React from "react"
import { createPortal, flushSync } from "react-dom"
import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { MoreHorizontalIcon } from "lucide-react"
import { hasNativeRO } from "../lib/env"
import { useScrollFocusable } from "../lib/scroll"
import { mouseInHand } from "../lib/return-focus"
import { truncateText, useComposedRefs } from "../lib/text"
import { cn } from "../lib/utils"
import { part } from "../lib/part"
import { Button } from "./button"
import { useKitStrings } from "./kit-provider"
import { Popover, PopoverContent, PopoverTrigger } from "./popover"
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip"

/**
 * The room a page's scrollbar takes: none where scrollbars lie over the page, else as wide as
 * the theme's. CSS cannot tell. The first frame reads its own as it mounts: read from the observer
 * alone, the page was painted once without that room, and its lines broke again a frame later. The
 * next frames start from what the last one read.
 */
let scrollbarRoom: string | undefined
function readRoom({ style, offsetWidth, clientWidth }: HTMLElement) {
  // Hidden, a frame has no width to read.
  if (!offsetWidth) return
  // Not its content box: a frame that is padded has no wider scrollbar.
  scrollbarRoom = `${offsetWidth - clientWidth}px`
  if (style.getPropertyValue("--frame-scrollbar") !== scrollbarRoom)
    style.setProperty("--frame-scrollbar", scrollbarRoom)
}
const frameSizes =
  typeof ResizeObserver === "undefined"
    ? undefined
    : new ResizeObserver((entries) => {
        for (const { target } of entries) readRoom(target as HTMLElement)
      })

/**
 * The frame of a top-level page: its scroller and, inside it, one centred column. Every page in it
 * has the same gutter, top padding and width, with the scrollbar's room always reserved, so a title
 * keeps its place from page to page. Put the PageHeader first, then the sections. `width="full"` is
 * for a canvas or a wide table. `className` styles the scroller; `contentClassName` the column.
 */
function PageFrame({
  className,
  contentClassName,
  width = "default",
  children,
  ref,
  style,
  ...props
}: React.ComponentProps<"div"> & {
  width?: "default" | "full"
  contentClassName?: string
}) {
  const frame = React.useRef<HTMLDivElement>(null)
  React.useLayoutEffect(() => {
    const el = frame.current!
    if (scrollbarRoom === undefined) readRoom(el)
    frameSizes?.observe(el)
    return () => frameSizes?.unobserve(el)
  }, [])
  return (
    <div
      ref={useComposedRefs(frame, ref)}
      data-slot="page-frame"
      data-width={width}
      className={cn("pk-page-frame", className)}
      style={{ "--frame-scrollbar": scrollbarRoom ?? "0px", ...style } as React.CSSProperties}
      {...props}
    >
      <div data-slot="page-frame-content" className={cn("pk-page-frame-content", contentClassName)}>
        {children}
      </div>
    </div>
  )
}

/**
 * A sideways scroller in a PageFrame's column (a board, a week grid, a row of chips) that runs out
 * to the frame's edges: at rest its content starts on the gutter line, and at the end its last item
 * stops a gutter from the edge. What continues past an edge fades out. While it overflows it is a
 * tab stop: name it with `aria-label`. Put it directly in the column.
 */
function PageFrameBleed({ className, ref, tabIndex, ...props }: React.ComponentProps<"div">) {
  const scrollRef = useScrollFocusable<HTMLDivElement>(tabIndex)
  const composedRef = useComposedRefs(scrollRef, ref)
  return (
    <div
      ref={composedRef}
      data-slot="page-frame-bleed"
      tabIndex={tabIndex}
      className={cn("pk-page-frame-bleed", className)}
      {...props}
    />
  )
}

/** The bar the page's PageHeader stands in, and under it the place its description keeps. */
const PageBarContext = React.createContext<HTMLElement | null>(null)
/** Undefined outside a bar; null until the description's place is there. */
const PageIntroContext = React.createContext<HTMLElement | null | undefined>(undefined)

const NEVER = () => () => {}

/** Puts the bar's row in the page: before the page's own effects, which measure what is on it. */
function PageBarRow({ row, hidden, windowDrag }: { row: HTMLElement; hidden: boolean; windowDrag: boolean }) {
  const place = React.useRef<HTMLDivElement>(null)
  React.useLayoutEffect(() => {
    row.hidden = hidden
    row.toggleAttribute("data-window-drag", windowDrag)
    if (row.parentNode !== place.current) place.current!.append(row)
  }, [row, hidden, windowDrag])
  return <div ref={place} className="contents" />
}

/**
 * A page under one fixed top bar, for an app shell with one row across the window's top. The
 * PageHeader inside it stands in the bar on one line: the title keeps 10rem, or its own width when
 * that is less, and ends in an ellipsis with its full text as a hint; actions that do not fit go into
 * the "…" menu. The description stays in the page. `disabled` leaves the header there too (a phone).
 */
function PageBar({
  className,
  disabled = false,
  windowDrag = false,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  disabled?: boolean
  /** The bar is a desktop window's top row and drags it, every control on it left out. */
  windowDrag?: boolean
}) {
  // The bar is there before the page is, also for a page that starts out of sight (an Activity that
  // is hidden, which attaches no ref), and stays the same one as the page goes and comes back.
  const [row] = React.useState(() => {
    if (typeof document === "undefined") return null
    const el = document.createElement("div")
    el.className = "pk-page-bar-row"
    el.dataset.slot = "page-bar-row"
    return el
  })
  const bar = React.useSyncExternalStore(NEVER, () => row, () => null)
  return (
    <div
      data-slot="page-bar"
      data-disabled={disabled ? "" : undefined}
      className={cn("pk-page-bar flex size-full min-h-0 min-w-0 flex-col", className)}
      {...props}
    >
      {bar && <PageBarRow row={bar} hidden={disabled} windowDrag={windowDrag} />}
      {/* `relative`: a page drawn as an absolute sheet (an app's window) fills this, not the bar. */}
      <div data-slot="page-bar-content" className="pk-page-bar-content relative min-h-0 min-w-0 flex-1">
        <PageBarContext value={disabled ? null : bar}>{bar && children}</PageBarContext>
      </div>
    </div>
  )
}

/**
 * The head of a page: its title (the page's one `h1`), a line under it, the page's own actions at
 * the end, and, for a page about one thing (an agent, a model, a plugin), that thing's mark before
 * the title. Inside a `PageBar` it stands in that bar. The other sizes stay where they are, for one
 * thing inside a page, a dialog or a panel: `size="md"` keeps the page's title size, `size="sm"` is one
 * step down. Give their title `render={<h2 />}`.
 */
function PageHeader({
  className,
  size = "default",
  ...props
}: React.ComponentProps<"header"> & { size?: "default" | "md" | "sm" }) {
  const bar = React.useContext(PageBarContext)
  const [intro, setIntro] = React.useState<HTMLElement | null>(null)
  // Kept as the page goes out of sight, so that its description comes back with it.
  const keepIntro = React.useCallback((el: HTMLElement | null) => {
    if (el) setIntro(el)
  }, [])
  const inBar = size === "default" ? bar : null
  const header = (
    <header
      data-slot="page-header"
      data-size={size}
      className={cn(
        "pk-page-header group/page-header flex min-w-0 items-center",
        inBar ? "flex-nowrap" : "flex-wrap",
        className
      )}
      {...props}
    />
  )
  if (!inBar) return header
  return (
    <>
      <div ref={keepIntro} data-slot="page-header-intro" className="empty:hidden" />
      <PageIntroContext value={intro}>{createPortal(header, inBar)}</PageIntroContext>
    </>
  )
}

/** The mark of the one thing the page is about: an Avatar, a logo, an icon tile. */
const PageHeaderMedia = part("div", "pk-page-header-media", "flex shrink-0 items-center self-start")

/** The title and the line under it. */
const PageHeaderContent = part("div", "pk-page-header-content", "flex min-w-0 grow flex-col")

/**
 * The page's name, an `h1` by default (`render={<h2 />}` in a dialog). Facts that sit on the
 * name's line (a Badge, a version, a "?" popover) go inside it, after the text.
 */
function PageHeaderTitle({ className, render, children, ...props }: useRender.ComponentProps<"h1">) {
  const inBar = React.useContext(PageIntroContext) !== undefined
  return useRender({
    defaultTagName: "h1",
    props: mergeProps<"h1">(
      {
        className: cn(
          "pk-page-header-title pk-font-heading flex min-w-0 flex-wrap items-center",
          className
        ),
        children: inBar ? truncateText(children) : children,
      },
      props
    ),
    render,
    state: { slot: "page-header-title" },
  })
}

/** One line under the title: what the page holds, or the entity's id. */
function PageHeaderDescription({ className, render, ...props }: useRender.ComponentProps<"p">) {
  const intro = React.useContext(PageIntroContext)
  const line = useRender({
    defaultTagName: "p",
    props: mergeProps<"p">({ className: cn("pk-page-header-description", className) }, props),
    render,
    state: { slot: "page-header-description" },
  })
  if (intro === null) return null
  return intro ? createPortal(line, intro) : line
}

/** Actions that go into the "…" menu before the others when room is short. */
function PageHeaderSecondary({ children }: React.PropsWithChildren) {
  return <>{children}</>
}

/** Actions that are always in the "…" menu: the rare ones, and the ones that reset something. */
function PageHeaderMore({ children }: React.PropsWithChildren) {
  return <>{children}</>
}

type Rank = "action" | "secondary" | "more"
type Action = { key: string; node: React.ReactNode; rank: Rank }

/** The header's actions one by one: a fragment, PageHeaderSecondary or PageHeaderMore is its children. */
function listActions(children: React.ReactNode, rank: Rank = "action"): Action[] {
  return React.Children.toArray(children).flatMap((node, index) => {
    if (!React.isValidElement<{ children?: React.ReactNode }>(node)) return { key: `${index}`, node, rank }
    const key = String(node.key)
    const inner =
      node.type === React.Fragment
        ? rank
        : node.type === PageHeaderSecondary
          ? "secondary"
          : node.type === PageHeaderMore
            ? "more"
            : null
    if (inner === null) return { key, node, rank }
    return listActions(node.props.children, inner).map((action) => ({ ...action, key: key + action.key }))
  })
}

/** The least a title is cut to, and on a bar the least and the most a field keeps, in rem. */
const TITLE_ROOM = 10
const FIELD_ROOM = 9
const FIELD_WIDTH = 12
/** The full width of a field in the page (`.pk-page-header-actions`): a line is broken by it. */
const FIELD_FULL = 14
/** What a title with a line under it asks for (`.pk-page-header-content`), in rem. */
const DESCRIBED = 15
const FIELD =
  ':is([data-slot="input"], [data-slot="input-group"], [data-slot="search-input"], [data-grow])'

/** The boxes on the row in `el`, which has none itself. A select's hidden input is fixed elsewhere. */
function boxesIn(el: Element): Element[] {
  return [...el.children].flatMap((child) => {
    const { display, position } = getComputedStyle(child)
    if (display === "contents") return boxesIn(child)
    return /absolute|fixed/.test(position) ? [] : [child]
  })
}

function widthOf(boxes: Element[]) {
  const seen = boxes.map((el) => el.getBoundingClientRect()).filter((box) => box.width)
  return Math.max(0, Math.max(...seen.map((box) => box.right)) - Math.min(...seen.map((box) => box.left)))
}

/**
 * What an action says, as far as its props tell: words, counts and what else they hold. One in the
 * menu has no width that could change, but another one on the row once this is another.
 */
function wordsOf(value: unknown, depth = 6): string {
  if (typeof value === "function" || typeof value === "symbol") return ""
  if (typeof value !== "object" || value === null) return `${value}`
  const inner = React.isValidElement(value)
    ? value.props
    : Array.isArray(value) || Object.getPrototypeOf(value) === Object.prototype
      ? value
      : null
  return inner && depth ? Object.values(inner).map((part) => wordsOf(part, depth - 1)).join() : ""
}

const textSize = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
const gapOf = (el: Element) => parseFloat(getComputedStyle(el).columnGap) || 0

let pen: CanvasRenderingContext2D | null | undefined

/** What a field keeps, in px: room for its whole placeholder, as far as its full width has it. */
function fieldRoom(field: HTMLElement, rem: number) {
  const input = field.matches("input") ? field : field.querySelector("input")
  const words = input?.getAttribute("placeholder")
  if (!input || !words || !hasNativeRO()) return FIELD_ROOM * rem
  pen ??= document.createElement("canvas").getContext("2d")
  if (!pen) return FIELD_ROOM * rem
  const { font, paddingLeft, paddingRight } = getComputedStyle(input)
  pen.font = font
  const around = field.offsetWidth - input.clientWidth + parseFloat(paddingLeft) + parseFloat(paddingRight)
  const needs = Math.ceil(around + pen.measureText(words).width) + 1
  return Math.max(FIELD_ROOM * rem, Math.min(FIELD_WIDTH * rem, needs))
}

/** Pressed for itself (a menu of its own, a tab, a field's clear button), not to do something and go. */
const STAYS_OPEN = `[aria-haspopup], [role], ${FIELD} *`

type Seen = { width: number; order: number; words?: string }
/** The keys of the actions in the menu, whether the last one on the row is the solid button, and
 * whether the row is under the title. */
type Fit = { folded: string; solid: boolean; wrapped: boolean }

const sameFit = (a: Fit, b: Fit) =>
  a.folded === b.folded && a.solid === b.solid && a.wrapped === b.wrapped

const fits = new WeakMap<Element, () => void>()

/** Fits the page headers in `within` to the width they have now, for who moves a page before the frame is drawn. */
function fitPageHeaders(within: ParentNode): void {
  for (const header of within.querySelectorAll('[data-slot="page-header"]')) fits.get(header)?.()
}

/**
 * The page's own controls (search, filters, create), at the end of the title's row. When they do not
 * all fit beside the title they go under it, a field (an input part, or anything marked `data-grow`)
 * first, on a line of its own. Then the `PageHeaderSecondary` ones that still have no room move into
 * a "…" menu. In a `PageBar`, which has one line, whatever does not fit goes there: the secondary
 * ones, then the others from the last to the first, then a field, the one solid button last. Each is
 * one labelled child: an icon button's `aria-label` is its name in the menu. A dialog it opens
 * belongs to the page: the action is gone once the menu closes.
 *
 * What each needs is measured when it or the text changes; a header that gets narrower (a panel's
 * edge dragged) only compares.
 */
function PageHeaderActions({ className, children, ref, ...props }: React.ComponentProps<"div">) {
  const inBar = React.useContext(PageIntroContext) !== undefined
  const t = useKitStrings()
  const [open, setOpen] = React.useState(false)
  const [fit, setFit] = React.useState<Fit>({ folded: "", solid: false, wrapped: false })
  const actions = listActions(children)
  const latest = React.useRef({ actions, fit })
  latest.current = { actions, fit }
  const seen = React.useRef(new Map<string, Seen>()).current
  /** The text size, the room between two actions, and what the title and the rest of the line take. */
  const line = React.useRef({ rem: 0, gap: 0, beside: 0 })
  /** The header's width as its observer gave it, with the parts of a pixel `clientWidth` leaves out. */
  const given = React.useRef(0)
  const watched = React.useRef(new Set<Element>()).current
  const observer = React.useRef<ResizeObserver>(null)
  const box = React.useRef<HTMLDivElement>(null)
  const composedRef = useComposedRefs(box, ref)
  const popup = React.useRef<HTMLDivElement>(null)
  /** What had the focus as the row was about to change: an action on it, or the menu ("…"). */
  const held = React.useRef<string>(null)
  const headerOf = () => box.current?.closest<HTMLElement>('[data-slot="page-header"]')

  /** Another shape. What had the focus and is drawn elsewhere then loses it: see `restore`. */
  const shape = React.useCallback((next: React.SetStateAction<Fit>) => {
    const { activeElement } = document
    held.current = box.current?.contains(activeElement)
      ? (activeElement!.closest<HTMLElement>("[data-action]")?.dataset.action ?? "…")
      : popup.current?.contains(activeElement)
        ? "…"
        : null
    setFit(next)
  }, [])
  /** Gives the focus back: to the menu's button for what went in, to what came `out` of the menu. None
   * to who has the mouse in hand, as after a popover. */
  const restore = (out: string) => {
    const key = held.current
    held.current = null
    // The row itself holds it for the menu that went (lib/return-focus.tsx).
    const isLost = () => [document.body, box.current].includes(document.activeElement as HTMLElement)
    if (key === null || mouseInHand() || !isLost()) return
    const more = box.current!.querySelector<HTMLElement>(":scope > [aria-haspopup]")
    if (more) return more.focus({ preventScroll: true })
    // A group of choices knows a moment after it is drawn which one Tab stops at.
    requestAnimationFrame(() => {
      const at = `:scope > [data-action="${CSS.escape(key === "…" ? out : key)}"]`
      const stop = ':is(button, a, input, [tabindex="0"]):not([tabindex="-1"], [aria-hidden])'
      if (isLost()) box.current?.querySelector<HTMLElement>(`${at} ${stop}`)?.focus({ preventScroll: true })
    })
  }

  /** Reads what the actions on the row need, and the title. */
  const read = React.useCallback(() => {
    const row = box.current
    const header = row?.closest<HTMLElement>('[data-slot="page-header"]')
    // Out of sight nothing has a width.
    if (!row || !header?.clientWidth) return
    const rem = textSize()
    const words = new Map(latest.current.actions.map((action) => [action.key, wordsOf(action.node)]))
    const boxes: Element[] = []
    for (const el of row.querySelectorAll<HTMLElement>(":scope > [data-action]")) {
      const key = el.dataset.action!
      const field = el.querySelector<HTMLElement>(FIELD)
      const kept = !field ? 0 : inBar ? fieldRoom(field, rem) : FIELD_FULL * rem
      if (kept && inBar) field!.style.minWidth = `${kept}px`
      const own = field ? [] : boxesIn(el)
      boxes.push(...own)
      seen.set(key, {
        width: kept || widthOf(own),
        order: field ? 2 : el.querySelector(".pk-button-variant-default") ? 3 : 1,
        words: words.get(key) ?? "",
      })
    }
    for (const el of boxes) if (!watched.has(el)) observer.current?.observe(el)
    for (const el of watched) if (!boxes.includes(el)) observer.current?.unobserve(el)
    watched.clear()
    for (const el of boxes) watched.add(el)
    const between = gapOf(header)
    const content = header.querySelector(':scope > [data-slot="page-header-content"]')
    let beside = 0
    for (const el of header.children) {
      if (el !== row && el !== content) beside += (el as HTMLElement).offsetWidth + between
    }
    const title = content?.querySelector('[data-slot="page-header-title"]')
    if (title && inBar) {
      const parts = [...title.children]
      const own = parts.reduce((sum, el) => sum + el.scrollWidth, gapOf(title) * (parts.length - 1))
      const kept = Math.min(own + 1, TITLE_ROOM * rem)
      header.style.setProperty("--page-title-room", `${kept}px`)
      beside += kept + between
    } else if (title) {
      const range = document.createRange()
      range.selectNodeContents(title)
      const described = content!.querySelector('[data-slot="page-header-description"]')
      beside += Math.max(range.getBoundingClientRect().width, described ? DESCRIBED * rem : 0) + between
    }
    line.current = { rem, gap: gapOf(row), beside }
  }, [inBar, seen, watched])

  /** What a header of `width` has room for. Reads nothing. */
  const fitTo = React.useCallback(
    (width: number): Fit => {
      const { rem, gap, beside } = line.current
      const all = latest.current.actions
      const widthOf = (action: Action) => seen.get(action.key)?.width ?? 0
      const order = (action: Action) =>
        action.rank === "secondary" ? 0 : (seen.get(action.key)?.order ?? 1)
      // The first to go first. An action drawn as nothing takes no room and stays.
      let row = all
        .filter((action) => action.rank !== "more" && widthOf(action) > 0)
        .reverse()
        .sort((a, b) => order(a) - order(b))
      const more = 2 * rem + gap
      const menu = all.some((action) => action.rank === "more")
      const need = () => row.reduce((sum, action) => sum + widthOf(action) + gap, menu ? more - gap : -gap)
      // Widths come in parts of a pixel, and on a page an action without room for all of it wraps.
      let room = width - beside - (inBar ? 0 : 1)
      const wrapped = !inBar && need() > room
      if (wrapped) {
        row = row.filter((action) => order(action) !== 2)
        room = width - 1
      }
      let used = need()
      if (!menu && used > room) used += more
      let gone = 0
      while (used > room && gone < row.length && (inBar || order(row[gone]) === 0)) {
        used -= widthOf(row[gone++]) + gap
      }
      const folded = row.slice(0, gone)
      const last = all.filter((action) => action.rank !== "more" && !folded.includes(action)).at(-1)
      return {
        folded: folded.map((action) => action.key).join("\n"),
        solid: last !== undefined && order(last) === 3,
        wrapped,
      }
    },
    [inBar, seen]
  )

  const wasFolded = React.useRef("")
  React.useLayoutEffect(() => {
    restore(wasFolded.current.split("\n")[0]!)
    if (fit.folded) wasFolded.current = fit.folded
    read()
    const width = given.current || headerOf()?.clientWidth
    if (!width) return
    const next = fitTo(width)
    const onRow = (key: string) => box.current!.querySelector(`:scope > [data-action="${CSS.escape(key)}"]`)
    if (!sameFit(next, fit) || (next.folded && next.folded.split("\n").some(onRow))) shape(next)
  })
  // Out of sight the words and the text size may change: a page that comes back measures anew.
  React.useLayoutEffect(() => () => seen.clear(), [seen])
  React.useLayoutEffect(() => {
    const header = headerOf()
    if (!header || !hasNativeRO()) return
    // Before the frame is painted, so a window made narrower never draws two controls on one place.
    const show = (next: Fit) => {
      if (!sameFit(next, latest.current.fit)) flushSync(() => shape(next))
    }
    // Another text size or font: what is in the menu goes on the row to be measured, too. From an open
    // one it goes there once that closes, and has its old width until then. The menu's own words may
    // bring the font.
    const anew = () => {
      for (const one of seen.values()) one.words = undefined
      flushSync(() => shape((was) => ({ ...was })))
    }
    const changed = (width: number, own: boolean) => {
      if (!width) return
      if (textSize() !== line.current.rem) return anew()
      if (own) read()
      show(fitTo(width))
    }
    const resize = new ResizeObserver((entries) => {
      const at = entries.find((entry) => entry.target === header)
      // A button may say less in the same frame, as a switch does that knows the page's width.
      const own = entries.some((entry) => entry !== at)
      if (at) given.current = at.contentRect.width
      changed(given.current || header.clientWidth, own)
    })
    observer.current = resize
    resize.observe(header)
    for (const el of watched) resize.observe(el)
    fits.set(header, () => {
      given.current = header.clientWidth
      changed(given.current, true)
    })
    document.fonts?.addEventListener("loadingdone", anew)
    return () => {
      resize.disconnect()
      given.current = 0
      observer.current = null
      fits.delete(header)
      document.fonts?.removeEventListener("loadingdone", anew)
    }
  }, [fitTo, read, seen, shape, watched])

  const folded = new Set(fit.folded.split("\n"))
  // One in the menu that says something else now is drawn on the row first, to be measured there.
  const inMenu = (action: Action) =>
    action.rank === "more" ||
    (folded.has(action.key) && (open || seen.get(action.key)?.words === wordsOf(action.node)))
  const cells = actions
    .filter((action) => !inMenu(action))
    .map((action) => (
      <div key={action.key} data-action={action.key} className="contents">
        {action.node}
      </div>
    ))
  const menu = [
    ...actions.filter((action) => action.rank !== "more" && inMenu(action)),
    ...actions.filter((action) => action.rank === "more"),
  ]
  // Also while its last action is on the row to be measured: the button holds the focus.
  const hasMenu = menu.length > 0 || fit.folded !== ""
  // All of it is on the row now: the menu does not open by itself as the row gets short again.
  if (open && !hasMenu) setOpen(false)
  if (hasMenu) {
    // Before the solid button, which keeps the row's end.
    cells.splice(
      fit.solid ? cells.length - 1 : cells.length,
      0,
      <Popover key="…" open={open} onOpenChange={setOpen}>
        <Tooltip>
          <TooltipTrigger
            render={
              <PopoverTrigger
                render={<Button variant="outline" size="icon-sm" aria-label={t.moreActions} />}
              />
            }
          >
            <MoreHorizontalIcon />
          </TooltipTrigger>
          <TooltipContent hidden={open}>{t.moreActions}</TooltipContent>
        </Tooltip>
        {/* Gone once closed: what an action opens is the page's, never held by the action. */}
        <PopoverContent
          ref={popup}
          align="end"
          aria-label={t.moreActions}
          className="pk-page-header-menu"
          onClick={(event) => {
            const pressed = (event.target as Element).closest("button, a")
            if (pressed && event.currentTarget.contains(pressed) && !pressed.matches(STAYS_OPEN)) {
              setOpen(false)
            }
          }}
        >
          {menu.map((action) => (
            <React.Fragment key={action.key}>{action.node}</React.Fragment>
          ))}
        </PopoverContent>
      </Popover>
    )
  }
  return (
    <div
      ref={composedRef}
      data-slot="page-header-actions"
      data-wrapped={fit.wrapped || undefined}
      className={cn("pk-page-header-actions flex max-w-full min-w-0 items-center", className)}
      {...props}
    >
      {cells}
    </div>
  )
}

export {
  fitPageHeaders,
  PageBar,
  PageFrame,
  PageFrameBleed,
  PageHeader,
  PageHeaderMedia,
  PageHeaderContent,
  PageHeaderTitle,
  PageHeaderDescription,
  PageHeaderActions,
  PageHeaderSecondary,
  PageHeaderMore,
}
