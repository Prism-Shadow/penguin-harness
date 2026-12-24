import * as React from "react"
import { part } from "../lib/part"
import { cn } from "../lib/utils"

/** A settings section: its heading and line, a rounded card of Item rows with hairlines, a footnote. */
const InsetGroup = part("div", "pk-inset-group")

/**
 * The heading with controls at its end: InsetGroupLabel and InsetGroupDescription at the start, an
 * InsetGroupAction at the end. The controls go under the words where both don't fit on one line.
 */
const InsetGroupHeader = part("div", "pk-inset-group-header", "flex min-w-0 flex-wrap items-center gap-2")

const InsetGroupAction = part("div", "pk-inset-group-action", "ms-auto flex min-w-0 flex-wrap items-center gap-2")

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

export { InsetGroup, InsetGroupHeader, InsetGroupAction, InsetGroupLabel, InsetGroupDescription, InsetGroupContent, InsetGroupFootnote, InsetGroupFooter }
