import * as React from "react"
import { createPortal } from "react-dom"
import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { useScrollFocusable } from "../lib/scroll"
import { useComposedRefs } from "../lib/text"
import { cn } from "../lib/utils"
import { part } from "../lib/part"

/**
 * The frame of a top-level page: the page's scroller and, inside it, one centred column. Every
 * page that uses it has the same gutter, the same top padding and the same width, so a title keeps
 * its place when the reader moves between pages; the scrollbar's room is always reserved, so a page
 * that scrolls and one that does not line up too. Put the PageHeader first, then the page's
 * sections. `width="full"` drops the maximum width for a page that is a canvas or a wide table.
 * The frame is also what a PageHeader measures to know it is narrow (see PageHeaderActions).
 * `className` styles the scroller; `contentClassName` the column (its gap, for one).
 */
function PageFrame({
  className,
  contentClassName,
  width = "default",
  children,
  ...props
}: React.ComponentProps<"div"> & {
  width?: "default" | "full"
  contentClassName?: string
}) {
  return (
    <div data-slot="page-frame" data-width={width} className={cn("pk-page-frame", className)} {...props}>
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
const PageIntroContext = React.createContext<HTMLElement | null>(null)

/**
 * A page under one fixed top bar: for an app shell that keeps one row across the window's top, the
 * sidebar's controls and then the page's title and actions. The PageHeader inside it, wherever the
 * page renders it, is drawn in the bar: its title (at a ChatHeader's size), its mark and its actions
 * on one line, always, the secondary ones folding by the page's width as they do in a PageFrame. Its
 * description stays where the header was, the first line of the page. A page with no PageHeader
 * leaves the bar empty and without its rule, so every page's content starts at one height.
 * `disabled` draws no bar and leaves the header in the page (a phone); the page stays mounted when
 * it changes.
 */
function PageBar({
  className,
  disabled = false,
  children,
  ...props
}: React.ComponentProps<"div"> & { disabled?: boolean }) {
  const [bar, setBar] = React.useState<HTMLElement | null>(null)
  return (
    <div
      data-slot="page-bar"
      data-disabled={disabled ? "" : undefined}
      className={cn("pk-page-bar flex size-full min-h-0 min-w-0 flex-col", className)}
      {...props}
    >
      {/* Kept while disabled, so that turning the bar on never waits for it and remounts the page. */}
      <div ref={setBar} hidden={disabled} data-slot="page-bar-row" className="pk-page-bar-row" />
      {/* `relative`: a page drawn as an absolute sheet (an app's window) fills this, not the bar. */}
      <div data-slot="page-bar-content" className="pk-page-bar-content relative min-h-0 min-w-0 flex-1">
        {/* The page mounts once its bar is there, in the same paint: its header never moves. */}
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
  const inBar = size === "default" ? bar : null
  const header = (
    <header
      data-slot="page-header"
      data-size={size}
      data-collapse-below={collapseBelow}
      className={cn(
        "pk-page-header group/page-header flex min-w-0 flex-wrap items-center",
        className
      )}
      {...props}
    />
  )
  if (!inBar) return header
  return (
    <>
      <div ref={setIntro} data-slot="page-header-intro" className="empty:hidden" />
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
function PageHeaderTitle({ className, render, ...props }: useRender.ComponentProps<"h1">) {
  return useRender({
    defaultTagName: "h1",
    props: mergeProps<"h1">(
      {
        className: cn(
          "pk-page-header-title pk-font-heading flex min-w-0 flex-wrap items-center",
          className
        ),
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
  const line = <PageHeaderDescriptionLine {...props} />
  return intro ? createPortal(line, intro) : line
}

/**
 * The page's own controls (search, filters, create), at the end of the title row. In a narrow
 * PageFrame they go under the title, starting at its leading edge: a search field among them (an
 * Input, an InputGroup, a SearchInput, or anything marked `data-grow`) takes a full-width line of
 * its own, first, with the buttons on the line under it; the actions inside `PageHeaderSecondary`
 * go away, and `PageHeaderMore` (a menu of those same actions) takes their place, so one primary
 * action and one more button are what stay.
 */
const PageHeaderActions = part("div", "pk-page-header-actions", "flex max-w-full min-w-0 items-center")

/** Actions shown beside the title on a wide page and folded away on a narrow one. */
const PageHeaderSecondary = part("div", "pk-page-header-secondary")

/**
 * Shown only where PageHeaderSecondary is folded: hold a "more" menu here (a DropdownMenu on an
 * icon button) that lists the same actions.
 */
const PageHeaderMore = part("div", "pk-page-header-more")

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
