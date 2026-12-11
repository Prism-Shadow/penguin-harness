"use client"

import { Tooltip as TooltipPrimitive } from "@base-ui/react/tooltip"
import { cn } from "../lib/utils"

/**
 * The first tooltip in a group waits `delay` ms (500 by default, DESIGN.md §Motion) so that a
 * pointer passing over a row of icons does not fire one per icon; once one is open, its
 * neighbours open at once and without animation.
 */
function TooltipProvider({
  delay = 500,
  ...props
}: TooltipPrimitive.Provider.Props) {
  return (
    <TooltipPrimitive.Provider
      data-slot="tooltip-provider"
      delay={delay}
      {...props}
    />
  )
}

const POPUP = '[role="menu"], [role="menubar"], [role="listbox"], [role="dialog"], [role="alertdialog"]'

/**
 * True when focus came back to the trigger from a popup that just closed (a menu dismissed with
 * Escape or an item chosen from the keyboard), not from the person moving to it.
 */
function isReturnedFocus(event: Event | undefined) {
  if (!(event instanceof FocusEvent)) return false
  const trigger = event.target
  if (!(trigger instanceof Element)) return false
  const from = event.relatedTarget
  // The popup can be gone before focus lands; a popup trigger focused from nowhere was returned to.
  if (!(from instanceof Element)) return trigger.hasAttribute("aria-haspopup")
  const popup = from.closest(POPUP)
  return popup !== null && !popup.contains(trigger)
}

/**
 * A tooltip does not open on focus handed back by a closing menu or dialog: it would repeat what
 * the trigger just did, and take the next Escape (the one meant for the sheet or dialog around
 * it) for itself.
 */
function Tooltip({ onOpenChange, ...props }: TooltipPrimitive.Root.Props) {
  return (
    <TooltipPrimitive.Root
      data-slot="tooltip"
      onOpenChange={(open, details) => {
        if (open && details.reason === "trigger-focus" && isReturnedFocus(details.event)) {
          details.cancel()
          return
        }
        onOpenChange?.(open, details)
      }}
      {...props}
    />
  )
}

function TooltipTrigger({ ...props }: TooltipPrimitive.Trigger.Props) {
  return <TooltipPrimitive.Trigger data-slot="tooltip-trigger" {...props} />
}

function TooltipContent({
  className,
  side = "top",
  sideOffset = 4,
  align = "center",
  alignOffset = 0,
  children,
  ...props
}: TooltipPrimitive.Popup.Props &
  Pick<
    TooltipPrimitive.Positioner.Props,
    "align" | "alignOffset" | "side" | "sideOffset"
  >) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Positioner
        align={align}
        alignOffset={alignOffset}
        side={side}
        sideOffset={sideOffset}
        className="isolate z-50"
      >
        <TooltipPrimitive.Popup
          data-slot="tooltip-content"
          className={cn(
            "pk-tooltip-content z-50 w-fit max-w-xs origin-(--transform-origin) bg-foreground text-background",
            className
          )}
          {...props}
        >
          {children}
          <TooltipPrimitive.Arrow className="pk-tooltip-arrow pk-tooltip-arrow-logical z-50 bg-foreground fill-foreground data-[side=bottom]:top-1 data-[side=left]:top-1/2! data-[side=left]:-right-1 data-[side=left]:-translate-y-1/2 data-[side=right]:top-1/2! data-[side=right]:-left-1 data-[side=right]:-translate-y-1/2 data-[side=top]:-bottom-2.5" />
        </TooltipPrimitive.Popup>
      </TooltipPrimitive.Positioner>
    </TooltipPrimitive.Portal>
  )
}

export { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider }
