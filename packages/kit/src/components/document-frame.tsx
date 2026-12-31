import * as React from "react"
import { cn } from "../lib/utils"

/**
 * A document that the browser draws itself, a PDF or a web page at an address, in the frame other
 * previews have. It fills the height it is given, and at least 24rem. `variant="page"` is for a web
 * page: it lies on white, as in a browser's tab, whatever the theme. Give what you did not write a
 * `sandbox`; for HTML you hold as text, `HtmlPreview` does that for you.
 */
function DocumentFrame({
  variant = "default",
  className,
  ...props
}: Omit<React.ComponentProps<"iframe">, "title"> & {
  variant?: "default" | "page"
  /** The frame's accessible name: what the document is called. */
  title: string
}) {
  return (
    <iframe
      data-slot="document-frame"
      className={cn(
        "block h-full min-h-96 w-full rounded-lg border",
        variant === "page" ? "bg-white" : "bg-muted",
        className
      )}
      {...props}
    />
  )
}

export { DocumentFrame }
