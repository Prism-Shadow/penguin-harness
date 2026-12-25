import * as React from "react"
import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { cva, type VariantProps } from "class-variance-authority"
import { hasChildElement, useAncestorFlag } from "../lib/dom-flag"
import { textOf, truncateText, useComposedRefs } from "../lib/text"
import { cn } from "../lib/utils"

import { Separator } from "./separator"
import { part } from "../lib/part"

/** True inside an ItemGroup, whose role="list" needs its Items to be list items. */
const ItemGroupContext = React.createContext(false)

function ItemGroup({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <ItemGroupContext.Provider value={true}>
      <div
        role="list"
        data-slot="item-group"
        className={cn(
          "pk-item-group group/item-group flex w-full flex-col",
          className
        )}
        {...props}
      />
    </ItemGroupContext.Provider>
  )
}

function ItemSeparator({
  className,
  ...props
}: React.ComponentProps<typeof Separator>) {
  const inGroup = React.useContext(ItemGroupContext)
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
 * at rest and the hover wash under the pointer.
 */
function Item({
  className,
  variant = "default",
  size = "default",
  interactive,
  render,
  ...props
}: useRender.ComponentProps<"div"> &
  VariantProps<typeof itemVariants> & { interactive?: boolean }) {
  const inGroup = React.useContext(ItemGroupContext)
  // In a group, a plain Item is the list item. A link or button Item cannot take that role,
  // so it is wrapped in one instead.
  const wrap = inGroup && render !== undefined
  const hasDescription = hasChildElement(props.children, (el) => el.type === ItemDescription, true)
  const element = useRender({
    defaultTagName: "div",
    props: mergeProps<"div">(
      {
        className: cn(itemVariants({ variant, size, className })),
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
  if (!wrap) return <ItemGroupContext.Provider value={false}>{element}</ItemGroupContext.Provider>
  return (
    <ItemGroupContext.Provider value={false}>
      <div role="listitem" data-slot="item-listitem" className="flex">
        {element}
      </div>
    </ItemGroupContext.Provider>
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

function ItemMedia({
  className,
  variant = "default",
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof itemMediaVariants>) {
  return (
    <div
      data-slot="item-media"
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
        children: truncateText(children, lines === 2 ? "line-clamp-2 min-w-0 text-start" : undefined, {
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

function ItemActions({
  compact = false,
  className,
  ...props
}: React.ComponentProps<"div"> & {
  /** For a word or two (a small button, a status): on a phone they stay beside the text too, and go under it only where large type would leave it a narrow column. */
  compact?: boolean
}) {
  return (
    <div
      data-slot="item-actions"
      data-compact={compact ? "" : undefined}
      className={cn("pk-item-actions flex items-center", className)}
      {...props}
    />
  )
}

const ItemHeader = part("div", "pk-item-header", "flex basis-full items-center justify-between")

const ItemFooter = part("div", "pk-item-footer", "flex basis-full items-center justify-between")

export {
  Item,
  ItemMedia,
  ItemContent,
  ItemActions,
  ItemGroup,
  ItemSeparator,
  ItemTitle,
  ItemDescription,
  ItemHeader,
  ItemFooter,
  itemVariants,
  itemMediaVariants,
}
