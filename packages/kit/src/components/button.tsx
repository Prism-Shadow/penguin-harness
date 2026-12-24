import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "../lib/utils"

const buttonVariants = cva(
  "pk-button group/button inline-flex max-w-full shrink-0 items-center justify-center outline-none select-none disabled:pointer-events-none disabled:opacity-50 aria-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0",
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
      className={cn(buttonVariants({ variant, size, shape, className }))}
      disabled={unchanged || disabled}
      {...props}
    />
  )
}

export { Button, buttonVariants }
