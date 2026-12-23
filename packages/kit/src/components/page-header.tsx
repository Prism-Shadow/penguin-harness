import * as React from "react"
import { createPortal, flushSync } from "react-dom"
import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { MoreHorizontalIcon } from "lucide-react"
import { hasNativeRO } from "../lib/env"
import { useScrollFocusable } from "../lib/scroll"
import { truncateText, useComposedRefs } from "../lib/text"
import { cn } from "../lib/utils"
import { part } from "../lib/part"
import { Button } from "./button"
import { useKitStrings } from "./kit-provider"
import { Popover, PopoverContent, PopoverTrigger } from "./popover"
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip"

/**
 * The room a page's scrollbar takes: none where scrollbars lie over the page, else as wide as
 * the theme's. CSS cannot tell, so every frame reads its own once it is laid out, before it is
 * painted, and the next one starts from what the last one read.
 */
let scrollbarRoom = "0px"
const frameSizes =
  typeof ResizeObserver === "undefined"
    ? undefined
    : new ResizeObserver((entries) => {
        for (const { target, borderBoxSize, contentBoxSize } of entries) {
          const { style } = target as HTMLElement
          const width = borderBoxSize[0]!.inlineSize
          const room = `${width - contentBoxSize[0]!.inlineSize}px`
          // Hidden, a frame has no width to read.
          if (!width || style.getPropertyValue("--frame-scrollbar") === room) continue
          scrollbarRoom = room
          style.setProperty("--frame-scrollbar", room)
        }
      })

/**
 * The frame of a top-level page: the page's scroller and, inside it, one centred column. Every
 * page that uses it has the same gutter, the same top padding and the same width, so a title keeps
 * its place when the reader moves between pages; the scrollbar's room is always reserved, so a page
 * that scrolls and one that does not line up too, and the column is centred on the frame rather than
 * on what the scrollbar leaves of it. Put the PageHeader first, then the page's
 * sections. `width="full"` drops the maximum width for a page that is a canvas or a wide table.
 * The frame is also what a PageHeader measures to know it is narrow (see PageHeaderActions).
 * `className` styles the scroller; `contentClassName` the column (its gap, for one).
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
    frameSizes?.observe(el)
    return () => frameSizes?.unobserve(el)
  }, [])
  return (
    <div
      ref={useComposedRefs(frame, ref)}
      data-slot="page-frame"
      data-width={width}
      className={cn("pk-page-frame", className)}
      style={{ "--frame-scrollbar": scrollbarRoom, ...style } as React.CSSProperties}
      {...props}
    >
      <div data-slot="page-frame-content" className={cn("pk-page-frame-content", contentClassName)}>
        {children}
      </div>
    </div>
  )
}

/**
 * A sideways scroller in a PageFrame's column (a board of columns, a week grid, a row of chips
 * that does not wrap) that runs out to the frame's edges instead of being cut at the gutter. It
 * bleeds over the gutter on both sides and pads it back, so at rest its content starts on the
 * gutter line like everything else on the page, and scrolled to the end its last item stops a
 * gutter's width from the edge. What continues past an edge fades out over 1.5rem; content that
 * fits has no fade. While it overflows it is a tab stop, so the arrow keys scroll it (pass
 * `aria-label` to name it). Put it directly in the PageFrame's column; `className` styles the
 * scroller (its height, for a grid that fills the page).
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
function PageBarRow({ row, hidden }: { row: HTMLElement; hidden: boolean }) {
  const place = React.useRef<HTMLDivElement>(null)
  React.useLayoutEffect(() => {
    row.hidden = hidden
    if (row.parentNode !== place.current) place.current!.append(row)
  }, [row, hidden])
  return <div ref={place} className="contents" />
}

/**
 * A page under one fixed top bar, for an app shell that keeps one row across the window's top. The
 * PageHeader inside it, wherever the page renders it, is drawn in the bar on one line, always: the
 * title keeps a readable width (10rem, or its own when that is less) and ends in an ellipsis with
 * its full text as a hint, and the actions that do not fit go into the "…" menu. Its description
 * stays where the header was. Without a PageHeader the bar is empty and has no rule. `disabled`
 * leaves the header in the page (a phone), which stays mounted when it changes.
 */
function PageBar({
  className,
  disabled = false,
  children,
  ...props
}: React.ComponentProps<"div"> & { disabled?: boolean }) {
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
      {bar && <PageBarRow row={bar} hidden={disabled} />}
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
 * the title. The title sits on a row of the control height and the actions share that row, with
 * or without a description under the title. Inside a PageFrame narrower than `collapseBelow`
 * (`md`, 40rem; `sm` is 32rem, `lg` 56rem) the actions take their own row under the title, from
 * the leading edge. Inside a `PageBar` it stands in that bar instead. `size="sm"` is the same
 * anatomy one step down, for the head of a dialog or a panel about one thing; give its title
 * `render={<h2 />}`.
 */
function PageHeader({
  className,
  size = "default",
  collapseBelow = "md",
  ...props
}: React.ComponentProps<"header"> & {
  size?: "default" | "sm"
  /** The PageFrame width under which the actions move to their own row and the secondary ones fold. */
  collapseBelow?: "sm" | "md" | "lg"
}) {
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
      data-collapse-below={collapseBelow}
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

const PageHeaderDescriptionLine = part("p", "pk-page-header-description")

/** One line under the title: what the page holds, or the entity's id. */
function PageHeaderDescription(props: React.ComponentProps<"p">) {
  const intro = React.useContext(PageIntroContext)
  if (intro === null) return null
  const line = <PageHeaderDescriptionLine {...props} />
  return intro ? createPortal(line, intro) : line
}

/** Actions that go into the "…" menu before the others when room is short. */
function PageHeaderSecondary({ children }: { children?: React.ReactNode }) {
  return <>{children}</>
}

/** Actions that are always in the "…" menu: the rare ones, and the ones that reset something. */
function PageHeaderMore({ children }: { children?: React.ReactNode }) {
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

/** The PageFrame widths, in rem, under which a header in the page folds its secondary actions. */
const COLLAPSE_BELOW: Record<string, number> = { sm: 32, md: 40, lg: 56 }
/** The least a title is cut to, and the least and the full width of a field, in rem. */
const TITLE_ROOM = 10
const FIELD_ROOM = 9
const FIELD_WIDTH = 12
const FIELD =
  ':is([data-slot="input"], [data-slot="input-group"], [data-slot="search-input"], [data-grow])'

/** The width of what `el` holds; `el` itself has no box (`display: contents`). */
function widthIn(el: Element) {
  const range = document.createRange()
  range.selectNodeContents(el)
  // jsdom lays nothing out, and has no box for a range.
  return range.getBoundingClientRect?.().width ?? 0
}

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

/**
 * The page's own controls (search, filters, create), at the end of the title's row. The ones that
 * do not fit move into a "…" menu, a row each: first those in `PageHeaderSecondary`, then the others
 * from the last to the first, then a field, and the one solid button last. Each is one child,
 * labelled: an icon button's `aria-label` is its name in the menu. A dialog it opens belongs to
 * the page, since the action is gone once the menu closes.
 *
 * In a `PageBar` what fits is measured. In a PageFrame narrower than the header's `collapseBelow`
 * the secondary ones fold, and the actions go under the title: a field among them (an Input, an
 * InputGroup, a SearchInput, or anything marked `data-grow`) takes a line of its own, first.
 */
function PageHeaderActions({ className, children, ref, ...props }: React.ComponentProps<"div">) {
  const inBar = React.useContext(PageIntroContext) !== undefined
  const t = useKitStrings()
  const [open, setOpen] = React.useState(false)
  /** The keys of the actions in the menu, and whether the last one shown is the solid button. */
  const [fit, setFit] = React.useState({ folded: "", solid: false })
  const actions = listActions(children)
  const latest = React.useRef(actions)
  latest.current = actions
  const seen = React.useRef(new Map<string, { width: number; order: number }>()).current
  const box = React.useRef<HTMLDivElement>(null)
  const composedRef = useComposedRefs(box, ref)

  const measure = React.useCallback(() => {
    const row = box.current
    const header = row?.closest<HTMLElement>('[data-slot="page-header"]')
    if (!row || !header) return
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
    const shown = [...row.querySelectorAll<HTMLElement>(":scope > [data-action]")]
    for (const el of shown) {
      const field = el.querySelector<HTMLElement>(FIELD)
      const kept = field && inBar ? fieldRoom(field, rem) : 0
      if (kept) field!.style.minWidth = `${kept}px`
      seen.set(el.dataset.action!, {
        width: kept || widthIn(el),
        order: field ? 2 : el.querySelector(".pk-button-variant-default") ? 3 : 1,
      })
    }
    const all = latest.current
    const width = (action: Action) => seen.get(action.key)?.width ?? 0
    const order = (action: Action) =>
      action.rank === "secondary" ? 0 : (seen.get(action.key)?.order ?? 1)
    // The first to go first. An action drawn as nothing takes no room and stays.
    const movable = all
      .filter((action) => action.rank !== "more" && width(action) > 0)
      .reverse()
      .sort((a, b) => order(a) - order(b))
    let folded: Action[] = []
    if (inBar) {
      const gapOf = (el: Element) => parseFloat(getComputedStyle(el).columnGap) || 0
      const between = gapOf(header)
      const content = header.querySelector(':scope > [data-slot="page-header-content"]')
      let room = header.clientWidth
      for (const el of header.children) {
        if (el !== row && el !== content) room -= (el as HTMLElement).offsetWidth + between
      }
      const title = content?.querySelector('[data-slot="page-header-title"]')
      if (title) {
        const parts = [...title.children]
        const own = parts.reduce((sum, el) => sum + el.scrollWidth, gapOf(title) * (parts.length - 1))
        const kept = Math.min(own + 1, TITLE_ROOM * rem)
        header.style.setProperty("--page-title-room", `${kept}px`)
        room -= kept + between
      }
      const gap = gapOf(row)
      const more = 2 * rem + gap
      let used = movable.reduce((sum, action) => sum + width(action) + gap, -gap)
      if (all.some((action) => action.rank === "more")) used += more
      else if (used > room) used += more
      while (used > room && folded.length < movable.length) {
        const next = movable[folded.length]
        folded = [...folded, next]
        used -= width(next) + gap
      }
    } else {
      const frame = header.closest('[data-slot="page-frame"]')
      const below = (COLLAPSE_BELOW[header.dataset.collapseBelow ?? ""] ?? 0) * rem
      if (frame && frame.clientWidth < below) folded = movable.filter((a) => a.rank === "secondary")
    }
    const last = shown.at(-1)?.dataset.action
    const next = {
      folded: folded.map((action) => action.key).join("\n"),
      solid: last !== undefined && seen.get(last)?.order === 3,
    }
    setFit((was) => (was.folded === next.folded && was.solid === next.solid ? was : next))
  }, [inBar, seen])

  React.useLayoutEffect(measure)
  React.useLayoutEffect(() => {
    const row = box.current
    const header = row?.closest('[data-slot="page-header"]')
    if (!row || !header || !hasNativeRO()) return
    // Before the frame is painted, so a window made narrower never draws two controls on one place.
    const resize = new ResizeObserver(() => (inBar ? flushSync(measure) : measure()))
    resize.observe(header)
    resize.observe(row)
    return () => resize.disconnect()
  }, [inBar, measure])

  const folded = new Set(fit.folded.split("\n"))
  const cells = actions
    .filter((action) => action.rank !== "more" && !folded.has(action.key))
    .map((action) => (
      <div key={action.key} data-action={action.key} className="contents">
        {action.node}
      </div>
    ))
  const menu = [
    ...actions.filter((action) => action.rank !== "more" && folded.has(action.key)),
    ...actions.filter((action) => action.rank === "more"),
  ]
  if (menu.length > 0) {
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
      className={cn("pk-page-header-actions flex max-w-full min-w-0 items-center", className)}
      {...props}
    >
      {cells}
    </div>
  )
}

export {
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
