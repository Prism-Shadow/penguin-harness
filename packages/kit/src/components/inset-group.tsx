import * as React from "react"
import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { ItemListContext } from "../lib/item-list"
import { part, type Part } from "../lib/part"
import { cn } from "../lib/utils"

/** A settings section: its heading and line, a rounded card of Item rows with hairlines, a footnote. */
const InsetGroup = part("div", "pk-inset-group")

/**
 * The heading with controls at its end: InsetGroupLabel and InsetGroupDescription at the start, an
 * InsetGroupAction at the end. The words give way first: the controls go under them only
 * where less than 10rem would be left.
 */
const InsetGroupHeader = part("div", "pk-inset-group-header", "flex min-w-0 flex-wrap items-center gap-2 [&>*]:first:min-w-40 [&>*]:first:flex-1")

const InsetGroupAction = part("div", "pk-inset-group-action", "ms-auto flex min-w-0 flex-wrap items-center gap-2")

/** The section's heading over the card: an h2, the level under a settings page's h1 title. In a
 * section of a section, `render={<h3 />}`. */
function InsetGroupLabel({ className, render, ...props }: useRender.ComponentProps<"h2">) {
  return useRender({
    defaultTagName: "h2",
    props: mergeProps<"h2">({ className: cn("pk-inset-group-label", className) }, props),
    render,
    state: { slot: "inset-group-label" },
  })
}

/** One line under the heading: what the section holds, or who it applies to. */
const InsetGroupDescription = part("p", "pk-inset-group-description")

/**
 * The card. Each child is a row (an Item); a hairline runs between them. For rows that are things of
 * one kind, not settings, give it `role="list"` and an `aria-label`: its Items are list items then.
 */
const InsetGroupContent: Part<"div"> = ({ className, ...props }) => {
  const card = <div data-slot="inset-group-content" className={cn("pk-inset-group-content", className)} {...props} />
  return props.role === "list" ? <ItemListContext.Provider value={true}>{card}</ItemListContext.Provider> : card
}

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
