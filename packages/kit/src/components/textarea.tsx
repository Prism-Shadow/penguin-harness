import * as React from "react"
import { useShown } from "../lib/controlled"
import { cn } from "../lib/utils"

/**
 * It grows with its text, and a long word breaks, so it never makes the page around it wider.
 * `variant="code"` is for a prompt, a rule file or JSON: small, and every letter as wide.
 * `size="sm"` is for the cell of a table: small letters, as high as its one line.
 */
function Textarea({
  className,
  variant = "default",
  size = "default",
  value,
  ...props
}: React.ComponentProps<"textarea"> & { variant?: "default" | "code"; size?: "default" | "sm" }) {
  // As in Input: `undefined` after a text empties the field.
  const shown = useShown(value, undefined, "")
  return (
    <textarea
      data-slot="textarea"
      data-variant={variant}
      value={shown}
      className={cn(
        "pk-textarea flex field-sizing-content min-h-16 w-full wrap-anywhere outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50",
        // Under a finger the letters stay at 16px: a phone zooms into a field with smaller ones.
        size === "sm" && "min-h-7 px-2 py-1 text-xs md:text-xs pointer-coarse:text-base",
        className
      )}
      {...props}
    />
  )
}

export { Textarea }
