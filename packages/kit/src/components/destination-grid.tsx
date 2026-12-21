import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { part } from "../lib/part"

// A grid of places to go (apps, tools, sections), as a phone's app library draws them: large
// soft cards, the name at the top-left and the icon (an AppIcon) at the bottom-left, nothing else.
// Two columns on a phone, more as the width allows.
//
// A DestinationItem is the list item. It marks a drag over it with `data-drop`: "before" or
// "after" draws a line in the gap beside it, "into" a ring round its card; `data-lifted` dims the
// one being dragged. The caller runs the drag (HTML drag and drop, a sortable list) and only sets
// these, so nothing moves while a drag is under way.

const DestinationGrid = part("ul", "destination-grid", "grid gap-3")
const DestinationItem = part("li", "destination-item", "relative min-w-0")
const DestinationCardTitle = part("span", "destination-card-title", "line-clamp-2 text-base leading-snug font-medium break-keep wrap-break-word")
const DestinationCardIcon = part("span", "destination-card-icon", "relative mt-auto flex")
/** The card's top-end corner: an update dot, a state mark. */
const DestinationCardBadge = part("span", "destination-card-badge", "absolute end-3 top-3 flex")

/** The card: a button, or what `render` gives (a link). */
function DestinationCard({ render, ...props }: useRender.ComponentProps<"button">) {
  return useRender({
    defaultTagName: "button",
    render,
    props: mergeProps<"button">(
      { "data-slot": "destination-card", className:
          "pk-destination-card focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background", type: render ? undefined : "button" } as object,
      props
    ),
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
