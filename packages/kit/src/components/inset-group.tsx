import * as React from "react"
import { part } from "../lib/part"
import { cn } from "../lib/utils"

/** A grouped settings list: a caption, a rounded card of Item rows with hairlines, a footnote. */
const InsetGroup = part("div", "inset-group")

/** The caption over the card: who it applies to, or its name. */
const InsetGroupLabel = part("h3", "inset-group-label")

/** The card. Each child is a row (an Item); a hairline runs between them. */
const InsetGroupContent = part("div", "inset-group-content")

/** What the settings above mean, under the card. */
const InsetGroupFootnote = part("p", "inset-group-footnote")

/** The card's Reset and Save row: unfolds while `open` (unsaved edits), inert while folded. */
function InsetGroupFooter({ open = true, className, children, ...props }: React.ComponentProps<"div"> & { open?: boolean }) {
  return (
    <div
      data-slot="inset-group-footer"
      data-open={open ? "" : undefined}
      inert={!open}
      className={cn("pk-inset-group-footer", className)}
      {...props}
    >
      <div className="pk-inset-group-footer-body">{children}</div>
    </div>
  )
}

export { InsetGroup, InsetGroupLabel, InsetGroupContent, InsetGroupFootnote, InsetGroupFooter }
