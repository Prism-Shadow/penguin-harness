"use client"

import { Toggle as TogglePrimitive } from "@base-ui/react/toggle"
import { cva, type VariantProps } from "class-variance-authority"
import { AT_START, FOR_A_FINGER } from "../lib/control-place"
import { useFollowed } from "../lib/controlled"
import { cn } from "../lib/utils"

const toggleVariants = cva(
  "pk-toggle group/toggle inline-flex items-center justify-center whitespace-nowrap outline-none not-aria-pressed:hover:bg-muted focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "pk-toggle-variant-default",
        outline: "pk-toggle-variant-outline",
        // Several on at once, told from off side by side: an item that is on is filled like a
        // switch that is on.
        solid: "pk-toggle-variant-solid",
      },
      size: {
        default: "pk-toggle-size-default",
        xs: "h-6 min-w-6 rounded-md px-1.5 text-xs",
        sm: "pk-toggle-size-sm",
        lg: "pk-toggle-size-lg",
        icon: "pk-toggle-size-icon",
        "icon-sm": "pk-toggle-size-icon-sm",
      },
      /** `start` is a row of words: as wide as its place, regular weight, and it wraps and grows. */
      align: {
        center: "",
        start: AT_START,
      },
      /** At least 40px under a finger. */
      touch: {
        true: FOR_A_FINGER,
      },
    },
    compoundVariants: [
      { align: "start", size: "xs", className: "h-auto min-h-6 py-0.5" },
      { align: "start", size: "sm", className: "h-auto min-h-7 py-0.5" },
      { align: "start", size: "default", className: "h-auto min-h-8 py-1" },
      { align: "start", size: "lg", className: "h-auto min-h-9 py-1" },
    ],
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Toggle(given: TogglePrimitive.Props &
  VariantProps<typeof toggleVariants> & {
    /** Pressed, its outline icon is filled: a pin, a star. */
    filled?: boolean
  }) {
  const { className, variant = "default", size = "default", align, touch, filled = false, ...props } = useFollowed(given, "pressed", false)
  return (
    <TogglePrimitive
      data-slot="toggle"
      className={cn(
        toggleVariants({ variant, size, align, touch }),
        filled && "[&_svg]:transition-[fill] aria-pressed:[&_svg]:fill-current",
        className
      )}
      {...props}
    />
  )
}

export { Toggle, toggleVariants }
