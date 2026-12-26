"use client"

import { PreviewCard as PreviewCardPrimitive } from "@base-ui/react/preview-card"
import { closesWithPage, portalOfPage } from "../lib/page-overlays"
import { cn } from "../lib/utils"
import { POPUP_COLLISION_PADDING } from "./popover"

const HoverCardRoot = closesWithPage(PreviewCardPrimitive.Root)
const PagePortal = portalOfPage(PreviewCardPrimitive.Portal)

function HoverCard({ ...props }: PreviewCardPrimitive.Root.Props) {
  return <HoverCardRoot data-slot="hover-card" {...props} />
}

function HoverCardTrigger({ ...props }: PreviewCardPrimitive.Trigger.Props) {
  return (
    <PreviewCardPrimitive.Trigger data-slot="hover-card-trigger" {...props} />
  )
}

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
