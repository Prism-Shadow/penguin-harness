import * as React from "react"
import { useShown } from "../lib/controlled"
import { cn } from "../lib/utils"

/**
 * It grows with its text, and a long word breaks, so it never makes the page around it wider.
 * `variant="code"` is for a prompt, a rule file or JSON: small, and every letter as wide.
 */
function Textarea({
  className,
  variant = "default",
  value,
  ...props
}: React.ComponentProps<"textarea"> & { variant?: "default" | "code" }) {
  // As in Input: `undefined` after a text empties the field.
  const shown = useShown(value, undefined, "")
  return (
    <textarea
      data-slot="textarea"
      data-variant={variant}
      value={shown}
      className={cn(
        "pk-textarea flex field-sizing-content min-h-16 w-full wrap-anywhere outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50",
        className
      )}
      {...props}
    />
  )
}

export { Textarea }
