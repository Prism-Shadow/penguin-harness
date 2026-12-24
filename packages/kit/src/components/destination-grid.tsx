import * as React from "react"
import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { moveFocusInGrid } from "../lib/grid-focus"
import { part } from "../lib/part"
import { cn } from "../lib/utils"
import { Skeleton } from "./skeleton"
import { useTooltipArea } from "./tooltip"

// A grid of places to go (apps, tools, sections), as a phone's app library draws them: large
// bright cards, the name at the top-left and the icon (an AppIcon) at the bottom-left, nothing else.
// Under the pointer the icon answers, not the card: its own colour lights up behind it.
// Two columns on a phone, more as the width allows.
//
// A name takes two lines and is then cut with an ellipsis, whatever the language and however long
// its longest word; it never runs under the corner's badge. A card whose name is cut shows it whole
// in a tooltip, on hover and on keyboard focus, with the card's `hint` when it has one. The grid
// carries that one tooltip for all its cards. The arrow keys, Home and End walk the cards as they are
// laid out.
//
// A DestinationItem is the list item. For a grid whose cards are dragged (`useDrag`, `DragRoom`)
// `data-drop="into"` on it draws a ring round the card that would take the dragged one in, and
// `data-lifted`, which `useDrag` sets, makes it the empty place of the card in the hand.

const cardOf = (target: Element) => target.closest<HTMLElement>(".pk-destination-card")

/** What a card's tooltip says: its name when that is cut, then its hint, unless it holds the name. */
function hintOf(card: HTMLElement) {
  const title = card.querySelector(".pk-destination-card-title")
  const hint = card.dataset.hint ?? ""
  // A pixel of slack: a line's height is rounded.
  if (!title || title.scrollHeight <= title.clientHeight + 1 || hint.includes(title.textContent)) return hint
  return hint ? `${title.textContent}\n${hint}` : title.textContent
}

const walk = (event: React.KeyboardEvent<HTMLElement>) =>
  moveFocusInGrid(event, event.currentTarget.querySelectorAll<HTMLElement>(".pk-destination-card"))

function DestinationGrid({ className, children, ...props }: React.ComponentProps<"ul">) {
  const { area, tooltip } = useTooltipArea(cardOf, hintOf)
  return (
    <>
      <ul {...mergeProps<"ul">(area, { onKeyDown: walk }, props)} data-slot="destination-grid" className={cn("pk-destination-grid", className)}>
        {children}
      </ul>
      {tooltip}
    </>
  )
}
const DestinationItem = part("li", "pk-destination-item")
const DestinationCardTitle = part("span", "pk-destination-card-title")
const DestinationCardIcon = part("span", "pk-destination-card-icon")
/** The card's top-end corner: a state's mark, an icon with a shape of its own. */
const DestinationCardBadge = part("span", "pk-destination-card-badge")
/** A word or two beside the icon, at the card's bottom end: what waits in it, that it runs. */
const DestinationCardNote = part("span", "pk-destination-card-note")

/**
 * The card: a button, or what `render` gives (a link). `hint` says what the card does not show: why
 * it does not open, what its mark means.
 */
function DestinationCard({ render, className, hint, ...props }: useRender.ComponentProps<"button"> & { hint?: string }) {
  return useRender({
    defaultTagName: "button",
    render,
    props: {
      type: render ? undefined : "button",
      "data-hint": hint,
      ...props,
      className: cn("pk-destination-card", className),
    } as Record<string, unknown>,
  })
}

/** A card that is still being asked for: the card itself, with grey where its name and icon will be. */
function DestinationCardSkeleton({ iconSize = 40 }: { iconSize?: number }) {
  const edge = `${iconSize / 16}rem`
  return (
    <DestinationItem>
      <DestinationCard render={<div />} inert>
        <DestinationCardTitle>
          <Skeleton className="pk-destination-card-skeleton" />
        </DestinationCardTitle>
        <DestinationCardIcon>
          <Skeleton className="pk-destination-card-skeleton" style={{ width: edge, height: edge }} />
        </DestinationCardIcon>
      </DestinationCard>
    </DestinationItem>
  )
}

export {
  DestinationGrid,
  DestinationItem,
  DestinationCard,
  DestinationCardTitle,
  DestinationCardIcon,
  DestinationCardBadge,
  DestinationCardNote,
  DestinationCardSkeleton,
}
