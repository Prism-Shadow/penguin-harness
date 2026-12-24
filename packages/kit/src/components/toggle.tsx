"use client"

import { Toggle as TogglePrimitive } from "@base-ui/react/toggle"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "../lib/utils"

const toggleVariants = cva(
  "pk-toggle group/toggle inline-flex items-center justify-center whitespace-nowrap outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "pk-toggle-variant-default",
        outline: "pk-toggle-variant-outline",
        // Several on at once, told from off side by side: an item that is on is filled like a
        // switch that is on, and the pointer keeps that fill.
        solid: "pk-toggle-variant-solid hover:bg-(--toggle-hover)",
      },
      size: {
        default: "pk-toggle-size-default",
        sm: "pk-toggle-size-sm",
        lg: "pk-toggle-size-lg",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Toggle({
  className,
  variant = "default",
  size = "default",
  ...props
}: TogglePrimitive.Props & VariantProps<typeof toggleVariants>) {
  return (
    <TogglePrimitive
      data-slot="toggle"
      className={cn(toggleVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Toggle, toggleVariants }
