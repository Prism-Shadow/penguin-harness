import * as React from "react"
import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "../lib/utils"

import { Separator } from "./separator"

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
  return (
    <Separator
      data-slot="item-separator"
      // A list may only hold list items; between them the rule is decoration.
      role={inGroup ? "none" : undefined}
      orientation="horizontal"
      className={cn("pk-item-separator", className)}
      {...props}
    />
  )
}

const itemVariants = cva(
  "pk-item group/item flex w-full flex-wrap items-center transition-colors duration-100 outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:ring-ring [a]:transition-colors",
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

function Item({
  className,
  variant = "default",
  size = "default",
  render,
  ...props
}: useRender.ComponentProps<"div"> & VariantProps<typeof itemVariants>) {
  const inGroup = React.useContext(ItemGroupContext)
  // In a group, a plain Item is the list item. A link or button Item cannot take that role,
  // so it is wrapped in one instead.
  const wrap = inGroup && render !== undefined
  const element = useRender({
    defaultTagName: "div",
    props: mergeProps<"div">(
      {
        className: cn(itemVariants({ variant, size, className })),
        role: inGroup && !wrap ? "listitem" : undefined,
      },
      props
    ),
    render,
    state: {
      slot: "item",
      variant,
      size,
    },
  })
  if (!wrap) return element
  return (
    <div role="listitem" data-slot="item-listitem" className="flex">
      {element}
    </div>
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

function ItemContent({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="item-content"
      className={cn(
        "pk-item-content flex min-w-0 flex-1 flex-col [&+[data-slot=item-content]]:flex-none",
        className
      )}
      {...props}
    />
  )
}

/** Wraps each run of text children in a truncating span, so a long title ends in an ellipsis. */
function truncateText(children: React.ReactNode) {
  const out: React.ReactNode[] = []
  let run: (string | number)[] = []
  const flush = () => {
    if (run.length === 0) return
    out.push(
      <span key={`text-${out.length}`} className="min-w-0 truncate">
        {run.join("")}
      </span>
    )
    run = []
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

function ItemTitle({ className, children, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="item-title"
      className={cn(
        "pk-item-title flex w-fit max-w-full min-w-0 items-center",
        className
      )}
      {...props}
    >
      {truncateText(children)}
    </div>
  )
}

function ItemDescription({ className, ...props }: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="item-description"
      className={cn(
        "pk-item-description line-clamp-2 font-normal [&>a]:underline [&>a]:underline-offset-4 [&>a:hover]:text-primary",
        className
      )}
      {...props}
    />
  )
}

function ItemActions({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="item-actions"
      className={cn("pk-item-actions flex items-center", className)}
      {...props}
    />
  )
}

function ItemHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="item-header"
      className={cn(
        "pk-item-header flex basis-full items-center justify-between",
        className
      )}
      {...props}
    />
  )
}

function ItemFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="item-footer"
      className={cn(
        "pk-item-footer flex basis-full items-center justify-between",
        className
      )}
      {...props}
    />
  )
}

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
