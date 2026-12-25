import * as React from "react"
import { cn } from "../lib/utils"

/**
 * It grows with its text, and a long word breaks, so it never makes the page around it wider.
 * `variant="code"` is for a prompt, a rule file or JSON: small, and every letter as wide.
 */
function Textarea({
  className,
  variant = "default",
  ...props
}: React.ComponentProps<"textarea"> & { variant?: "default" | "code" }) {
  return (
    <textarea
      data-slot="textarea"
      data-variant={variant}
      className={cn(
        "pk-textarea flex field-sizing-content min-h-16 w-full wrap-anywhere outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50",
        className
      )}
      {...props}
    />
  )
}

export { Textarea }
