import * as React from "react"
import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { cva, type VariantProps } from "class-variance-authority"
import { ShimmerText } from "../lib/text"
import { cn } from "../lib/utils"

const markerVariants = cva(
  "pk-marker group/marker relative flex w-full items-center",
  {
    variants: {
      variant: {
        default: "pk-marker-variant-default",
        separator: "pk-marker-variant-separator",
        border: "pk-marker-variant-border",
      },
    },
  }
)

function Marker({
  className,
  variant = "default",
  render,
  ...props
}: useRender.ComponentProps<"div"> & VariantProps<typeof markerVariants>) {
  return useRender({
    defaultTagName: "div",
    props: mergeProps<"div">(
      {
        className: cn(markerVariants({ variant, className })),
      },
      props
    ),
    render,
    state: {
      slot: "marker",
      variant,
    },
  })
}

function MarkerIcon({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="marker-icon"
      aria-hidden="true"
      className={cn("pk-marker-icon shrink-0", className)}
      {...props}
    />
  )
}

/** The marker's words. With the `shimmer` class a light passes over them while the work runs. */
function MarkerContent({ className, children, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="marker-content"
      className={cn("pk-marker-content min-w-0 wrap-break-word", className)}
      {...props}
    >
      <ShimmerText>{children}</ShimmerText>
    </span>
  )
}

export { Marker, MarkerIcon, MarkerContent, ShimmerText, markerVariants }
