import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import type { Colored } from "../lib/kind-color"
import { cn } from "../lib/utils"
import { part } from "../lib/part"

/** `variant="outline"` frames it, where it stands for a list or a file that isn't there yet; `muted` gives it a quiet ground. */
function Empty({
  variant = "default",
  className,
  ...props
}: React.ComponentProps<"div"> & { variant?: "default" | "outline" | "muted" }) {
  return (
    <div
      data-slot="empty"
      className={cn(
        "pk-empty flex w-full min-w-0 flex-1 flex-col items-center justify-center text-center text-balance",
        variant === "outline" && "border",
        variant === "muted" && "bg-muted/30",
        className
      )}
      {...props}
    />
  )
}

const EmptyHeader = part("div", "pk-empty-header", "flex max-w-sm flex-col items-center")

const emptyMediaVariants = cva(
  "pk-empty-media flex shrink-0 items-center justify-center [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "pk-empty-media-default",
        icon: "pk-empty-media-icon",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

/** The icon over the title. `color` puts it on a pale tile of that color. */
function EmptyMedia({
  className,
  color,
  variant = color ? "icon" : "default",
  ...props
}: Colored<React.ComponentProps<"div">> & VariantProps<typeof emptyMediaVariants>) {
  return (
    <div
      data-slot="empty-icon"
      data-variant={variant}
      data-color={color}
      className={cn(emptyMediaVariants({ variant, className }))}
      {...props}
    />
  )
}

const EmptyTitle = part("div", "pk-empty-title", "pk-font-heading")

function EmptyDescription({ className, ...props }: React.ComponentProps<"p">) {
  return (
    <div
      data-slot="empty-description"
      className={cn(
        "pk-empty-description text-muted-foreground [&>a]:underline [&>a]:underline-offset-4 [&>a:hover]:text-primary",
        className
      )}
      {...props}
    />
  )
}

const EmptyContent = part("div", "pk-empty-content", "flex w-full max-w-sm min-w-0 flex-col items-center text-balance")

export {
  Empty,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
  EmptyContent,
  EmptyMedia,
  emptyMediaVariants,
}
