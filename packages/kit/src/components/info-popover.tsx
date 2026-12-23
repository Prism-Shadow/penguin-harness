"use client"

import * as React from "react"
import { Popover as PopoverPrimitive } from "@base-ui/react/popover"
import { CircleHelpIcon } from "lucide-react"
import { fill } from "../lib/duration"
import { closesWithPage, closingPopupOfPage, portalOfPage } from "../lib/page-overlays"
import { useComposedRefs } from "../lib/text"
import { cn } from "../lib/utils"
import { useKitStrings } from "./kit-provider"
import {
  INFO_POPOVER_CLOSE_GRACE,
  INFO_POPOVER_CLOSED as CLOSED,
  reduceInfoPopover,
  type InfoPopoverEvent,
  type InfoPopoverState,
} from "../lib/info-popover-state"

const PopoverRoot = closesWithPage(PopoverPrimitive.Root)
const PagePortal = portalOfPage(PopoverPrimitive.Portal)
const PagePopup = closingPopupOfPage(PopoverPrimitive.Popup)

/**
 * A circled "?" right after a title, a column header, a field label or a total, which opens a
 * short explanation of it.
 *
 * - **Hover.** A mouse resting on the "?" opens the panel after the tooltip's delay (500ms). The
 *   panel stays while the pointer is in it, so its text can be selected and a link in it followed;
 *   leaving both closes it after a short grace.
 * - **Pin.** A click pins it open (a click on a hover-opened panel pins rather than closes it); a
 *   second click, an outside click, Esc or a scroll closes it. A press inside the panel pins it.
 * - **Keyboard.** Enter and Space toggle it. Focus alone opens nothing, so tabbing through a form
 *   of "?"s does not spray panels.
 * - **Touch and pen** do not hover: a tap is the click.
 *
 * The panel opens above the "?" so the value it explains, which sits beside or under the "?",
 * stays in view; with no room above it flips below (Base UI's collision handling).
 *
 * The decisions are the pure `reduceInfoPopover` (lib/info-popover-state); the component owns the
 * timer.
 */

function InfoPopover({
  subject,
  children,
  className,
  contentClassName,
  side = "top",
  align = "center",
  sideOffset = 4,
  delay = 500,
  closeDelay = INFO_POPOVER_CLOSE_GRACE,
  "aria-label": ariaLabel,
  ref,
  ...props
}: Omit<React.ComponentProps<"button">, "children"> &
  Pick<PopoverPrimitive.Positioner.Props, "side" | "align" | "sideOffset"> & {
    /** What it explains: folded into the accessible name, "More info: Vault". */
    subject?: string
    /** The explanation: at most two sentences, with a link for more. */
    children: React.ReactNode
    /** Classes for the panel. `className` goes on the "?". */
    contentClassName?: string
    /** How long a resting mouse waits before the panel opens, in ms. */
    delay?: number
    /** How long the panel outlives the pointer leaving it, in ms. */
    closeDelay?: number
  }) {
  const t = useKitStrings()
  const [open, setOpen] = React.useState(false)
  const [everOpened, setEverOpened] = React.useState(false)
  const state = React.useRef<InfoPopoverState>(CLOSED)
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const popupRef = React.useRef<HTMLDivElement>(null)
  const triggerRef = React.useRef<HTMLButtonElement>(null)
  const composedTriggerRef = useComposedRefs(ref, triggerRef)
  const panelId = React.useId()
  const waits = React.useRef({ open: delay, close: closeDelay })
  waits.current = { open: delay, close: closeDelay }

  // The state lives in a ref, so a leave and an enter in the same frame see each other; only
  // `open` renders.
  const dispatch = React.useCallback((event: InfoPopoverEvent) => {
    const prev = state.current
    const next = reduceInfoPopover(prev, event)
    state.current = next
    if (next.pending !== prev.pending) {
      if (timer.current !== null) clearTimeout(timer.current)
      timer.current = null
      const pending = next.pending
      if (pending !== null) {
        timer.current = setTimeout(() => {
          timer.current = null
          dispatch({ kind: "elapsed" })
        }, waits.current[pending])
      }
    }
    if (next.open !== prev.open) {
      if (next.open) setEverOpened(true)
      setOpen(next.open)
    }
  }, [])

  React.useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current)
    },
    []
  )

  // A scroll anywhere but inside the panel, or a resize, moves the "?" away from its panel.
  React.useEffect(() => {
    if (!open) return
    const onScroll = (event: Event) => {
      const target = event.target
      if (target instanceof Node && popupRef.current?.contains(target)) return
      dispatch({ kind: "dismiss" })
    }
    const onResize = () => dispatch({ kind: "dismiss" })
    window.addEventListener("scroll", onScroll, { capture: true, passive: true })
    window.addEventListener("resize", onResize)
    return () => {
      window.removeEventListener("scroll", onScroll, { capture: true })
      window.removeEventListener("resize", onResize)
    }
  }, [open, dispatch])

  const name = ariaLabel ?? (subject ? fill(t.moreInfoAbout, { subject }) : t.moreInfo)
  const leave = (event: React.PointerEvent) =>
    dispatch({ kind: "leave", pointerType: event.pointerType })

  return (
    <PopoverRoot
      data-slot="info-popover"
      open={open}
      onOpenChange={(_, details) => {
        dispatch(details.reason === "trigger-press" ? { kind: "toggle" } : { kind: "dismiss" })
      }}
    >
      <PopoverPrimitive.Trigger
        ref={composedTriggerRef}
        data-slot="info-popover-trigger"
        aria-label={name}
        // While open the panel describes the "?", so a screen reader reads the explanation.
        aria-describedby={open ? panelId : undefined}
        className={cn(
          "pk-info-popover-trigger inline-flex shrink-0 items-center justify-center outline-none",
          className
        )}
        onPointerEnter={(event) =>
          dispatch({ kind: "enter", part: "trigger", pointerType: event.pointerType })
        }
        onPointerLeave={leave}
        {...props}
      >
        <CircleHelpIcon aria-hidden="true" />
      </PopoverPrimitive.Trigger>
      {everOpened && (
        <PagePortal>
          <PopoverPrimitive.Positioner
            side={side}
            align={align}
            sideOffset={sideOffset}
            className="isolate z-50"
          >
            <PagePopup
              ref={popupRef}
              id={panelId}
              data-slot="info-popover-content"
              // The panel is a dialog: it carries the "?"'s name, "More info: Vault".
              aria-label={name}
              // Focus stays on the "?"; Tab moves into the panel's links.
              initialFocus={false}
              // Focus goes back to the "?" only from inside the panel, never from a field the
              // reader moved on to while a hover-opened panel closed.
              finalFocus={() => Boolean(popupRef.current?.contains(document.activeElement))}
              onPointerEnter={(event) =>
                dispatch({ kind: "enter", part: "panel", pointerType: event.pointerType })
              }
              onPointerLeave={leave}
              onPointerDown={() => dispatch({ kind: "press" })}
              className={cn(
                "pk-info-popover-content z-50 origin-(--transform-origin) outline-hidden",
                contentClassName
              )}
            >
              {children}
            </PagePopup>
          </PopoverPrimitive.Positioner>
        </PagePortal>
      )}
    </PopoverRoot>
  )
}

export { InfoPopover }
