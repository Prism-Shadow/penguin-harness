"use client"

import { PreviewCard as PreviewCardPrimitive } from "@base-ui/react/preview-card"
import { closesWithPage, portalOfPage } from "../lib/page-overlays"
import { slotted, type Of } from "../lib/part"
import { cn } from "../lib/utils"
import { POPUP_COLLISION_PADDING } from "./popover"

const HoverCardRoot = closesWithPage(PreviewCardPrimitive.Root)
const PagePortal = portalOfPage(PreviewCardPrimitive.Portal)

const HoverCard: Of<PreviewCardPrimitive.Root.Props> = slotted(HoverCardRoot, "hover-card")
const HoverCardTrigger: Of<PreviewCardPrimitive.Trigger.Props> = slotted(PreviewCardPrimitive.Trigger, "hover-card-trigger")

function HoverCardContent({
  className,
  side = "bottom",
  sideOffset = 4,
  align = "center",
  alignOffset = 4,
  collisionPadding = POPUP_COLLISION_PADDING,
  ...props
}: PreviewCardPrimitive.Popup.Props &
  Pick<
    PreviewCardPrimitive.Positioner.Props,
    "align" | "alignOffset" | "side" | "sideOffset" | "collisionPadding"
  >) {
  return (
    <PagePortal data-slot="hover-card-portal">
      <PreviewCardPrimitive.Positioner
        align={align}
        alignOffset={alignOffset}
        side={side}
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        className="isolate z-50"
      >
        <PreviewCardPrimitive.Popup
          data-slot="hover-card-content"
          className={cn(
            "pk-hover-card-content z-50 origin-(--transform-origin) outline-hidden",
            className
          )}
          {...props}
        />
      </PreviewCardPrimitive.Positioner>
    </PagePortal>
  )
}

export { HoverCard, HoverCardTrigger, HoverCardContent }
