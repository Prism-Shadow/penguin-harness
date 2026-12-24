import * as React from "react"
import { part } from "../lib/part"
import { cn } from "../lib/utils"

/** A settings section: its heading and line, a rounded card of Item rows with hairlines, a footnote. */
const InsetGroup = part("div", "pk-inset-group")

/** The heading's line when the section has a control of its own (update all, add): it stands at the line's end. */
const InsetGroupHeader = part("div", "pk-inset-group-header")

/** The section's heading over the card: an h2, the level under a settings page's h1 title. */
const InsetGroupLabel = part("h2", "pk-inset-group-label")

/** One line under the heading: what the section holds, or who it applies to. */
const InsetGroupDescription = part("p", "pk-inset-group-description")

/** The card. Each child is a row (an Item); a hairline runs between them. */
const InsetGroupContent = part("div", "pk-inset-group-content")

/** A note on the card as a whole, under it; what one row means is that row's description. */
const InsetGroupFootnote = part("p", "pk-inset-group-footnote")

/** The card's Reset and Save row, drawn while `open` (unsaved edits). */
function InsetGroupFooter({ open = true, className, children, ...props }: React.ComponentProps<"div"> & { open?: boolean }) {
  return (
    <div
      data-slot="inset-group-footer"
      data-open={open ? "" : undefined}
      hidden={!open}
      inert={!open}
      className={cn("pk-inset-group-footer", className)}
      {...props}
    >
      {children}
    </div>
  )
}

export { InsetGroup, InsetGroupHeader, InsetGroupLabel, InsetGroupDescription, InsetGroupContent, InsetGroupFootnote, InsetGroupFooter }
