"use client"

import * as React from "react"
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
  anchor,
  children,
  ...props
}: TooltipPrimitive.Popup.Props &
  Pick<
    TooltipPrimitive.Positioner.Props,
    "align" | "alignOffset" | "side" | "sideOffset" | "anchor"
  >) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Positioner
        anchor={anchor}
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

interface TooltipHint {
  anchor: Element
  label: string
  side?: TooltipPrimitive.Positioner.Props["side"]
  code?: boolean
}

/**
 * The hint's anchor: the element's box while it is in the document, its last box once a re-render
 * has removed it, so a hint fading out stays where it was instead of jumping to the page corner.
 */
function heldAnchor(el: Element) {
  let last = el.getBoundingClientRect()
  return {
    contextElement: el,
    getBoundingClientRect: () => (el.isConnected ? (last = el.getBoundingClientRect()) : last),
  }
}

/**
 * A single delayed hint for clipped labels and content generated outside React. Ordinary
 * TooltipTrigger elements own their own popup. Measuring after the delay avoids layout work
 * for every line the pointer crosses.
 */
function TooltipHints({ resolve, delay = 500 }: {
  resolve: (target: Element) => TooltipHint | null
  delay?: number
}) {
  const [hint, setHint] = React.useState<TooltipHint | null>(null)
  React.useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    let target: Element | null = null
    const close = () => {
      clearTimeout(timer)
      target = null
      setHint(null)
    }
    const show = (event: PointerEvent | FocusEvent) => {
      const el = event.target
      if (!(el instanceof Element) || el === target) return
      close()
      if ("pointerType" in event && event.pointerType === "touch") return
      if (el.closest('[data-slot="tooltip-trigger"],[data-slot="tooltip-content"],[title],[data-tooltip-owned]')) return
      target = el
      timer = setTimeout(() => {
        if (el.isConnected) setHint(resolve(el))
      }, delay)
    }
    const leave = (event: PointerEvent) => {
      if (event.relatedTarget instanceof Node && target?.contains(event.relatedTarget)) return
      close()
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") close()
    }
    // A re-render that replaces the hovered element (a route's content arriving under a still
    // pointer) takes the hint with it; the pointer is over something new.
    const detached = new MutationObserver(() => {
      if (target && !target.isConnected) close()
    })
    detached.observe(document.body, { childList: true, subtree: true })
    document.addEventListener("pointerover", show)
    document.addEventListener("pointerout", leave)
    document.addEventListener("pointerdown", close, true)
    document.addEventListener("focusin", show)
    document.addEventListener("focusout", close)
    window.addEventListener("keydown", escape, true)
    window.addEventListener("resize", close)
    window.addEventListener("scroll", close, true)
    return () => {
      clearTimeout(timer)
      detached.disconnect()
      document.removeEventListener("pointerover", show)
      document.removeEventListener("pointerout", leave)
      document.removeEventListener("pointerdown", close, true)
      document.removeEventListener("focusin", show)
      document.removeEventListener("focusout", close)
      window.removeEventListener("keydown", escape, true)
      window.removeEventListener("resize", close)
      window.removeEventListener("scroll", close, true)
    }
  }, [resolve, delay])
  // The root stays mounted, so the hint opens and closes on the tooltip's own fade; the last hint
  // is held while it fades out.
  const [shown, setShown] = React.useState<TooltipHint | null>(null)
  if (hint && hint !== shown) setShown(hint)
  const anchor = React.useMemo(() => shown && heldAnchor(shown.anchor), [shown])
  return (
    <Tooltip open={hint !== null} onOpenChangeComplete={(open) => !open && !hint && setShown(null)}>
      {shown && anchor && (
        <TooltipContent
          anchor={anchor}
          side={shown.side ?? "bottom"}
          className={cn("pointer-events-none whitespace-pre-wrap wrap-anywhere", shown.code && "font-mono")}
        >
          {shown.label}
        </TooltipContent>
      )}
    </Tooltip>
  )
}

export { TooltipHints, type TooltipHint }
