import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"
import { AT_START, FOR_A_FINGER } from "../lib/control-place"
import { cn } from "../lib/utils"

const buttonVariants = cva(
  "pk-button group/button inline-flex items-center outline-none select-none disabled:pointer-events-none disabled:opacity-50 aria-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "pk-button-variant-default",
        outline: "pk-button-variant-outline",
        /** A picker's trigger in a form: the SelectTrigger's surface (see style-penguin.css). */
        field: "pk-button-variant-field justify-start text-left",
        secondary: "pk-button-variant-secondary",
        ghost: "pk-button-variant-ghost",
        destructive: "pk-button-variant-destructive",
        link: "pk-button-variant-link",
      },
      size: {
        default: "pk-button-size-default",
        xs: "pk-button-size-xs",
        sm: "pk-button-size-sm",
        lg: "pk-button-size-lg",
        icon: "pk-button-size-icon",
        "icon-xs": "pk-button-size-icon-xs",
        "icon-sm": "pk-button-size-icon-sm",
        "icon-lg": "pk-button-size-icon-lg",
      },
      /** `pill` has round ends; an icon size becomes a circle. */
      shape: {
        default: "",
        pill: "pk-button-shape-pill",
        /** Fills a cell of a grid, edge to edge: a day of a calendar. */
        cell: "h-auto min-h-0 rounded-none p-0",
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
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  shape,
  align,
  touch,
  unchanged = false,
  disabled,
  ...props
}: ButtonPrimitive.Props &
  VariantProps<typeof buttonVariants> & {
    /** For Save and Reset: the form has no edits, so the button is off, whatever `disabled` says. */
    unchanged?: boolean
  }) {
  return (
    <ButtonPrimitive
      data-slot="button"
      // Off for want of an edit needs no reason beside it; the lint tells it from the others by this.
      data-unchanged={unchanged ? "" : undefined}
      className={cn(buttonVariants({ variant, size, shape, align, touch, className }))}
      disabled={unchanged || disabled}
      {...props}
    />
  )
}

export { Button, buttonVariants }
