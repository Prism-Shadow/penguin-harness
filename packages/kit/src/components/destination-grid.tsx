import { useRender } from "@base-ui/react/use-render"
import { part } from "../lib/part"
import { cn } from "../lib/utils"

// A grid of places to go (apps, tools, sections), as a phone's app library draws them: large
// soft cards, the name at the top-left and the icon (an AppIcon) at the bottom-left, nothing else.
// Two columns on a phone, more as the width allows.
//
// A DestinationItem is the list item. It marks a drag over it with `data-drop`: "before" or
// "after" draws a line in the gap beside it, "into" a ring round its card; `data-lifted` dims the
// one being dragged. The caller runs the drag (HTML drag and drop, a sortable list) and only sets
// these, so nothing moves while a drag is under way.

const DestinationGrid = part("ul", "pk-destination-grid")
const DestinationItem = part("li", "pk-destination-item")
const DestinationCardTitle = part("span", "pk-destination-card-title")
const DestinationCardIcon = part("span", "pk-destination-card-icon")
/** The card's top-end corner: an update dot, a state mark. */
const DestinationCardBadge = part("span", "pk-destination-card-badge")

/** The card: a button, or what `render` gives (a link). */
function DestinationCard({ render, className, ...props }: useRender.ComponentProps<"button">) {
  return useRender({
    defaultTagName: "button",
    render,
    props: { type: render ? undefined : "button", ...props, className: cn("pk-destination-card", className) },
  })
}

export {
  DestinationGrid,
  DestinationItem,
  DestinationCard,
  DestinationCardTitle,
  DestinationCardIcon,
  DestinationCardBadge,
}
