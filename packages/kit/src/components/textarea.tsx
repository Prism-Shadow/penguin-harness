import * as React from "react"
import { cn } from "../lib/utils"

/** It grows with its text. A long word breaks, so it never makes the page around it wider. */
function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "pk-textarea flex field-sizing-content min-h-16 w-full wrap-anywhere outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50",
        className
      )}
      {...props}
    />
  )
}

export { Textarea }
