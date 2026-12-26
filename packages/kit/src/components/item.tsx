import * as React from "react"
import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { cva, type VariantProps } from "class-variance-authority"
import { ChevronRightIcon } from "lucide-react"
import { hasChildElement, useAncestorFlag } from "../lib/dom-flag"
import { ItemListContext } from "../lib/item-list"
import { textOf, truncateText, useComposedRefs } from "../lib/text"
import type { Colored } from "../lib/kind-color"
import { cn } from "../lib/utils"

import { Separator } from "./separator"
import { part } from "../lib/part"

/**
 * A list of Items. `variant="outline"` is one frame round the list with a rule between its rows,
 * for a section's list or for names listed in a dialog. Give it a `max-h-*` class and a long one
 * scrolls inside its frame. `variant="muted"` is a frame on a muted ground without rules, for what a
 * delete or a change takes along. `flush`: with no frame, its icons and words stand on the edge of the
 * heading above.
 */
function ItemGroup({
  className,
  variant = "default",
  flush = false,
  ...props
}: React.ComponentProps<"div"> & { variant?: "default" | "outline" | "muted"; flush?: boolean }) {
  return (
    <ItemListContext.Provider value={true}>
      <div
        role="list"
        data-slot="item-group"
        data-flush={flush ? "" : undefined}
        className={cn(
          "pk-item-group group/item-group flex flex-col",
          !flush && "w-full",
          variant === "outline" && "pk-item-group-variant-outline",
          variant === "muted" && "rounded-lg border bg-muted/50 p-1",
          className
        )}
        {...props}
      />
    </ItemListContext.Provider>
  )
}

function ItemSeparator({
  className,
  ...props
}: React.ComponentProps<typeof Separator>) {
  const inGroup = React.useContext(ItemListContext)
  if (inGroup) return <GroupedItemSeparator className={className} {...props} />
  return (
    <Separator
      data-slot="item-separator"
      orientation="horizontal"
      className={cn("pk-item-separator", className)}
      {...props}
    />
  )
}

/**
 * Inside an ItemGroup (a list, which may only hold list items) the rule is decoration: an element
 * with role="none" and no aria-orientation, which role="none" does not allow. It still takes the
 * Separator's props: `render`, `orientation` (as data-orientation) and a function `className` or
 * `style`, resolved with the separator's state.
 */
function GroupedItemSeparator({
  className,
  style,
  orientation = "horizontal",
  render,
  ...props
}: React.ComponentProps<typeof Separator>) {
  const state = { orientation }
  return useRender({
    defaultTagName: "div",
    render,
    state,
    props: mergeProps<"div">(
      {
        role: "none",
        "data-slot": "item-separator",
        "data-orientation": orientation,
        className: cn(
          "shrink-0 bg-border data-horizontal:h-px data-horizontal:w-full data-vertical:w-px data-vertical:self-stretch",
          "pk-item-separator",
          typeof className === "function" ? className(state) : className
        ),
        style: typeof style === "function" ? style(state) : style,
      } as React.ComponentProps<"div">,
      props as React.ComponentProps<"div">
    ),
  })
}

const itemVariants = cva(
  "pk-item group/item flex w-full flex-wrap items-center outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:ring-ring",
  {
    variants: {
      variant: {
        default: "pk-item-variant-default",
        outline: "pk-item-variant-outline",
        muted: "pk-item-variant-muted",
      },
      size: {
        default: "pk-item-size-default",
        sm: "pk-item-size-sm",
        xs: "pk-item-size-xs",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

/**
 * A row of media, content and actions. `interactive` is for an Item that is one target as a whole
 * and reads as a card (a ticket on a board): it takes Card's interactive recipe, the ring
 * at rest and the hover wash under the pointer. `selected` gives the chosen one of several its
 * ground; say it to a screen reader too (`aria-pressed`, `aria-current`). `data-disabled` dims its text, and
 * `data-highlight`, set for a moment, rings the row that a link or a search result led to.
 */
function Item({
  className,
  variant = "default",
  size = "default",
  interactive,
  selected,
  render,
  ...props
}: useRender.ComponentProps<"div"> &
  VariantProps<typeof itemVariants> & { interactive?: boolean; selected?: boolean }) {
  const inGroup = React.useContext(ItemListContext)
  // In a group, a plain Item is the list item. A link or button Item cannot take that role,
  // so it is wrapped in one instead.
  const wrap = inGroup && render !== undefined
  const hasDescription = hasChildElement(props.children, (el) => el.type === ItemDescription, true)
  const element = useRender({
    defaultTagName: "div",
    props: mergeProps<"div">(
      {
        className: cn(itemVariants({ variant, size }), selected && "bg-accent", className),
        role: inGroup && !wrap ? "listitem" : undefined,
        "data-interactive": interactive ? "" : undefined,
        "data-has-description": hasDescription ? "" : undefined,
      } as React.ComponentProps<"div">,
      props
    ),
    render,
    state: {
      slot: "item",
      variant,
      size,
    },
  })
  // An Item's own children (an Item in a popover opened from ItemActions, say) are not in the
  // group's list.
  if (!wrap) return <ItemListContext.Provider value={false}>{element}</ItemListContext.Provider>
  return (
    <ItemListContext.Provider value={false}>
      <div role="listitem" data-slot="item-listitem" className="flex">
        {element}
      </div>
    </ItemListContext.Provider>
  )
}

/**
 * An Item that is one button as a whole: a row that opens what it names, over the page or beside it.
 * A row that leads to a page is a link instead (`<Item render={<Link />}>`). Its props are the
 * button's. In a list, wrap the rows in GlideHighlight for the hover fill.
 */
function ItemButton({
  variant,
  size,
  className,
  children,
  ...props
}: React.ComponentProps<"button"> & VariantProps<typeof itemVariants>) {
  return (
    <Item
      variant={variant}
      size={size}
      className={cn("text-start", className)}
      render={<button type="button" {...props} />}
    >
      {children}
    </Item>
  )
}

const itemMediaVariants = cva(
  "pk-item-media flex shrink-0 items-center justify-center [&_svg]:pointer-events-none",
  {
    variants: {
      variant: {
        default: "pk-item-media-variant-default",
        icon: "pk-item-media-variant-icon",
        image: "pk-item-media-variant-image",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

/** What leads the row. `color` puts its icon on a pale tile of that color, where that tells kinds apart. */
function ItemMedia({
  className,
  color,
  variant = color ? "icon" : "default",
  align,
  ...props
}: Colored<React.ComponentProps<"div">> &
  VariantProps<typeof itemMediaVariants> & {
    /** In a row with a description it stands at the title's height; `"center"` keeps it in the middle, for a row whose description is its only line. */
    align?: "center"
  }) {
  return (
    <div
      data-slot="item-media"
      data-align={align}
      data-color={color}
      data-variant={variant}
      className={cn(itemMediaVariants({ variant, className }))}
      {...props}
    />
  )
}

const ItemContent = part("div", "pk-item-content", "flex min-w-0 flex-1 flex-col [&+[data-slot=item-content]]:flex-none")

/**
 * The name, on one line with its full text as a title when cut. Render it as the row's link or
 * button (`render={<button type="button" />}`): it then covers the whole row, which answers the
 * pointer as one target, while `ItemActions` stay pressable above it.
 */
function ItemTitle({
  className,
  render,
  children,
  lines = 1,
  ...props
}: useRender.ComponentProps<"div"> & {
  /** `2` for a title that is a sentence: it wraps once before it is cut. */
  lines?: 1 | 2
}) {
  return useRender({
    defaultTagName: "div",
    render,
    props: mergeProps<"div">(
      {
        className: cn(
          "pk-item-title flex w-fit max-w-full min-w-0 items-center",
          render && "pk-item-link text-start outline-none after:absolute after:inset-0 after:content-['']",
          className
        ),
        children: truncateText(children, lines === 2 ? "line-clamp-2 min-w-0 wrap-anywhere text-start" : undefined, {
          titled: props.title == null,
          lines: lines === 2,
        }),
      },
      props
    ),
    state: { slot: "item-title" },
  })
}

function ItemDescription({ className, ref, ...props }: React.ComponentProps<"p">) {
  const localRef = React.useRef<HTMLParagraphElement>(null)
  const composedRef = useComposedRefs(localRef, ref)
  useAncestorFlag(localRef, '[data-slot="item"]', "data-has-description")
  return (
    <p
      ref={composedRef}
      data-slot="item-description"
      // Clamped to two lines: plain-text descriptions keep their full text as a tooltip.
      title={textOf(props.children)}
      className={cn(
        "pk-item-description line-clamp-2 font-normal [&>a]:underline [&>a]:underline-offset-4 [&>a:hover]:text-primary",
        className
      )}
      {...props}
    />
  )
}

/**
 * The row's controls, at its end. In a narrow InsetGroup they go under the text; `beside` keeps a
 * short button at the row's end there too.
 */
function ItemActions({ beside, className, ...props }: React.ComponentProps<"div"> & { beside?: boolean }) {
  return (
    <div
      data-slot="item-actions"
      data-beside={beside ? "" : undefined}
      className={cn("pk-item-actions flex items-center", className)}
      {...props}
    />
  )
}

/**
 * The end of a row that only leads somewhere (the whole Item is the link): the count or the date
 * given as children, then an arrow. It stays beside the text at every width.
 */
function ItemNext({ className, children, ...props }: React.ComponentProps<"div">) {
  return (
    <div data-slot="item-next" className={cn("pk-item-next", className)} {...props}>
      {children}
      <ChevronRightIcon aria-hidden className="rtl:-scale-x-100" />
    </div>
  )
}

const ItemHeader = part("div", "pk-item-header", "flex basis-full items-center justify-between")

const ItemFooter = part("div", "pk-item-footer", "flex basis-full items-center justify-between")

export {
  Item,
  ItemButton,
  ItemMedia,
  ItemContent,
  ItemActions,
  ItemNext,
  ItemGroup,
  ItemSeparator,
  ItemTitle,
  ItemDescription,
  ItemHeader,
  ItemFooter,
  itemVariants,
  itemMediaVariants,
}
