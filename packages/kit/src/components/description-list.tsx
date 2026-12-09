import type * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "../lib/utils"

const descriptionListVariants = cva("pk-description-list grid min-w-0 content-start", {
  variants: {
    orientation: {
      horizontal: "pk-description-list-orientation-horizontal grid-cols-[fit-content(40%)_minmax(0,1fr)]",
      vertical: "pk-description-list-orientation-vertical grid-cols-[minmax(0,1fr)]",
    },
    variant: {
      default: "pk-description-list-variant-default",
      bordered: "pk-description-list-variant-bordered",
    },
    size: {
      default: "pk-description-list-size-default",
      sm: "pk-description-list-size-sm",
    },
  },
  defaultVariants: {
    orientation: "horizontal",
    variant: "default",
    size: "default",
  },
})

/**
 * Label and value pairs (`<dl>`). Horizontal: the labels form one column as wide as the longest
 * label and the values take the rest. Vertical: each label sits above its value.
 */
function DescriptionList({
  className,
  orientation = "horizontal",
  variant = "default",
  size = "default",
  ...props
}: React.ComponentProps<"dl"> & VariantProps<typeof descriptionListVariants>) {
  return (
    <dl
      data-slot="description-list"
      data-orientation={orientation}
      data-variant={variant}
      data-size={size}
      className={cn(descriptionListVariants({ orientation, variant, size }), className)}
      {...props}
    />
  )
}

/** One pair. A `<div>` is the one wrapper HTML allows around a `<dt>` and its `<dd>`. */
function DescriptionListItem({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="description-list-item"
      className={cn("pk-description-list-item col-span-full grid min-w-0 grid-cols-subgrid", className)}
      {...props}
    />
  )
}

function DescriptionListTerm({ className, ...props }: React.ComponentProps<"dt">) {
  return (
    <dt
      data-slot="description-list-term"
      className={cn("pk-description-list-term min-w-0 wrap-break-word", className)}
      {...props}
    />
  )
}

/** The value. It breaks long words (paths, hashes, emails) instead of widening the list. */
function DescriptionListDetails({ className, ...props }: React.ComponentProps<"dd">) {
  return (
    <dd
      data-slot="description-list-details"
      className={cn("pk-description-list-details min-w-0 wrap-anywhere", className)}
      {...props}
    />
  )
}

export {
  DescriptionList,
  DescriptionListItem,
  DescriptionListTerm,
  DescriptionListDetails,
  descriptionListVariants,
}
