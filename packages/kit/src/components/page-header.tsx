import * as React from "react"
import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { useScrollFocusable } from "../lib/scroll"
import { useComposedRefs } from "../lib/text"
import { cn } from "../lib/utils"
import { part } from "../lib/part"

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

/**
 * The head of a page: its title (the page's one `h1`), a line under it, the page's own actions at
 * the end, and, for a page about one thing (an agent, a model, a plugin), that thing's mark before
 * the title. The title sits on a row of the control height and the actions share that row, with
 * or without a description under the title. Inside a PageFrame narrower than `collapseBelow`
 * (`md`, 40rem; `sm` is 32rem, `lg` 56rem) the actions take their own row under the title, from
 * the leading edge. `size="sm"` is the same anatomy one step down, for the head of a dialog or a
 * panel about one thing; give its title `render={<h2 />}`.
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
  return (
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

/** One line under the title: what the page holds, or the entity's id. */
const PageHeaderDescription = part("p", "pk-page-header-description")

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
