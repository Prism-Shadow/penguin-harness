import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { cva, type VariantProps } from "class-variance-authority"
import type { Colored } from "../lib/kind-color"
import { truncateText } from "../lib/text"
import { cn } from "../lib/utils"

const badgeVariants = cva(
  "pk-badge group/badge inline-flex w-fit max-w-full shrink-0 items-center justify-center overflow-hidden whitespace-nowrap focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:ring-ring aria-invalid:border-destructive focus-visible:aria-invalid:ring-destructive [&>svg]:pointer-events-none",
  {
    variants: {
      variant: {
        default: "pk-badge-variant-default",
        secondary: "pk-badge-variant-secondary",
        destructive: "pk-badge-variant-destructive",
        success: "pk-badge-variant-success",
        warning: "pk-badge-variant-warning",
        info: "pk-badge-variant-info",
        outline: "pk-badge-variant-outline",
        ghost: "pk-badge-variant-ghost",
        link: "pk-badge-variant-link",
      },
      /** `lg` holds an `icon-xs` button at its end, which it makes round: a chip that can be taken away. A button before it keeps its own size. */
      size: {
        default: "",
        sm: "h-4 px-1.5",
        lg: "h-6 has-[>button:last-child]:pe-0.5 [&>button:last-child]:size-5 [&>button:last-child]:rounded-full",
      },
      /** `circle` is for one or two digits, such as a day. */
      shape: {
        default: "",
        circle: "size-6 p-0",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

/** `color` says which kind it is, in place of a `variant`; a status keeps its variant (`success`, `warning`). */
function Badge({
  className,
  color,
  variant = color ? null : "default",
  size,
  shape,
  render,
  children,
  ...props
}: Colored<useRender.ComponentProps<"span"> & VariantProps<typeof badgeVariants>>) {
  return useRender({
    defaultTagName: "span",
    props: mergeProps<"span">(
      {
        className: cn(badgeVariants({ variant, size, shape }), className),
        // A badge never grows past its container: its text ends in an ellipsis, with a tooltip.
        children: truncateText(children, undefined, { titled: props.title == null }),
      },
      props
    ),
    render,
    state: {
      slot: "badge",
      variant,
      color,
    },
  })
}

export { Badge, badgeVariants }
