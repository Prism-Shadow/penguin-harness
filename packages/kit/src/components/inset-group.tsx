import * as React from "react"
import { part } from "../lib/part"
import { cn } from "../lib/utils"

/** A grouped settings list: a caption, a rounded card of Item rows with hairlines, a footnote. */
const InsetGroup = part("div", "pk-inset-group")

/** The caption over the card: who it applies to, or its name. */
const InsetGroupLabel = part("h3", "pk-inset-group-label")

/** The card. Each child is a row (an Item); a hairline runs between them. */
const InsetGroupContent = part("div", "pk-inset-group-content")

/** What the settings above mean, under the card. */
const InsetGroupFootnote = part("p", "pk-inset-group-footnote")

/** The card's Reset and Save row, drawn while `open` (unsaved edits). */
function InsetGroupFooter({ open = true, className, children, ...props }: React.ComponentProps<"div"> & { open?: boolean }) {
  return (
    <div
      data-slot="inset-group-footer"
      data-open={open ? "" : undefined}
      inert={!open}
      className={cn("pk-inset-group-footer", className)}
      {...props}
    >
      {children}
    </div>
  )
}

export { InsetGroup, InsetGroupLabel, InsetGroupContent, InsetGroupFootnote, InsetGroupFooter }
