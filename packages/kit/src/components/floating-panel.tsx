"use client"

import { XIcon } from "lucide-react"
import * as React from "react"
import { Dialog as FloatingPanelPrimitive } from "@base-ui/react/dialog"
import { popupOfPage, portalOfPage, staysWithPage } from "../lib/page-overlays"
import { holdPointer } from "../lib/resize-handle"
import { useScrollFocusable } from "../lib/scroll"
import { useComposedRefs } from "../lib/text"
import { cn } from "../lib/utils"
import { useKitStrings } from "./kit-provider"

import { Button } from "./button"
import { part } from "../lib/part"

const PanelRoot = staysWithPage(FloatingPanelPrimitive.Root)
const PanelPopup = popupOfPage(FloatingPanelPrimitive.Popup)
const PagePortal = portalOfPage(FloatingPanelPrimitive.Portal)

/**
 * A panel that floats in a corner of the viewport beside the page rather than over it: a side
 * conversation, a running task, an inspector. It is a non-modal dialog: the page stays usable, a
 * click outside does not close it, Esc does. The reader can resize it from its inner corner.
 */
function FloatingPanel({
  modal = false,
  disablePointerDismissal = true,
  ...props
}: FloatingPanelPrimitive.Root.Props) {
  return (
    <PanelRoot
      data-slot="floating-panel"
      modal={modal}
      disablePointerDismissal={disablePointerDismissal}
      {...props}
    />
  )
}

function FloatingPanelTrigger({ ...props }: FloatingPanelPrimitive.Trigger.Props) {
  return <FloatingPanelPrimitive.Trigger data-slot="floating-panel-trigger" {...props} />
}

function FloatingPanelClose({ ...props }: FloatingPanelPrimitive.Close.Props) {
  return <FloatingPanelPrimitive.Close data-slot="floating-panel-close" {...props} />
}

type FloatingPanelPlacement = "bottom-right" | "bottom-left" | "top-right" | "top-left"

/**
 * The panel, pinned to the viewport corner `placement` names. Size it with `className`
 * (`w-96 h-[28rem]` by default); its `min-*` and `max-*` sizes bound the resize. `resizable={false}`
 * removes the grip. `container` portals it into an element of yours instead of `<body>`; with
 * `className="absolute"` it then pins to that element's corner, not the viewport's.
 */
function FloatingPanelContent({
  className,
  children,
  placement = "bottom-right",
  resizable = true,
  showCloseButton = true,
  container,
  ref,
  ...props
}: FloatingPanelPrimitive.Popup.Props & {
  placement?: FloatingPanelPlacement
  resizable?: boolean
  showCloseButton?: boolean
  /** Where the panel is portalled; `<body>` by default. */
  container?: FloatingPanelPrimitive.Portal.Props["container"]
}) {
  const t = useKitStrings()
  const popupRef = React.useRef<HTMLDivElement>(null)
  const composedRef = useComposedRefs(popupRef, ref)
  return (
    <PagePortal data-slot="floating-panel-portal" container={container}>
      <PanelPopup
        ref={composedRef}
        data-slot="floating-panel-content"
        data-placement={placement}
        data-has-close={showCloseButton ? "" : undefined}
        // The panel itself takes focus on open (no ring: it is not a control), unless a control in
        // it asks for focus with `autoFocus` / `data-autofocus`. A scrolling body is a tab stop for
        // the keyboard, and shows its ring only when Tab reaches it.
        initialFocus={() =>
          popupRef.current?.querySelector<HTMLElement>("[autofocus], [data-autofocus]") ?? popupRef.current ?? true
        }
        className={cn(
          "pk-floating-panel-content fixed z-50 flex flex-col outline-none data-[placement^=bottom]:bottom-4 data-[placement^=top]:top-4 data-[placement$=left]:left-4 data-[placement$=right]:right-4",
          className
        )}
        {...props}
      >
        {children}
        {showCloseButton && (
          <FloatingPanelPrimitive.Close
            data-slot="floating-panel-close"
            render={<Button variant="ghost" className="pk-floating-panel-close" size="icon-sm" />}
          >
            <XIcon />
            <span className="sr-only">{t.close}</span>
          </FloatingPanelPrimitive.Close>
        )}
        {resizable && <FloatingPanelResizeGrip popupRef={popupRef} placement={placement} />}
      </PanelPopup>
    </PagePortal>
  )
}

/**
 * The grip on the corner facing the page (the top-left one for a bottom-right panel): dragging it
 * grows the panel away from the corner it is pinned to; with focus, the arrow keys do the same.
 * Escape during a drag puts the size back that the panel had before it.
 */
function FloatingPanelResizeGrip({
  popupRef,
  placement,
}: {
  popupRef: React.RefObject<HTMLDivElement | null>
  placement: FloatingPanelPlacement
}) {
  const t = useKitStrings()
  const growsLeft = placement.endsWith("right")
  const growsUp = placement.startsWith("bottom")
  // Ends the drag in hand: the panel may go in the middle of one.
  const end = React.useRef<(() => void) | null>(null)
  React.useEffect(() => () => end.current?.(), [])
  const resize = (width: number, height: number) => {
    const popup = popupRef.current
    if (!popup) return
    const style = getComputedStyle(popup)
    const bound = (v: number, min: string, max: string, limit: number) => {
      const lo = parseFloat(min) || 0
      const hi = Math.min(parseFloat(max) || Infinity, limit)
      return Math.round(Math.max(lo, Math.min(hi, v)))
    }
    popup.style.width = `${bound(width, style.minWidth, style.maxWidth, window.innerWidth - 32)}px`
    popup.style.height = `${bound(height, style.minHeight, style.maxHeight, window.innerHeight - 32)}px`
  }
  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={t.resizePanel}
      data-slot="floating-panel-resize-grip"
      className="pk-floating-panel-resize-grip absolute z-10 touch-none in-data-[placement^=bottom]:top-0 in-data-[placement^=top]:bottom-0 in-data-[placement$=left]:right-0 in-data-[placement$=right]:left-0"
      onPointerDown={(event) => {
        const popup = popupRef.current
        if (event.button !== 0 || !popup) return
        event.preventDefault()
        end.current?.()
        const { clientX: x, clientY: y } = event
        const from = popup.getBoundingClientRect()
        const { width, height } = popup.style
        popup.setAttribute("data-resizing", "")
        end.current = holdPointer(
          event.currentTarget,
          event.pointerId,
          (e) => {
            const dx = (e.clientX - x) * (growsLeft ? -1 : 1)
            const dy = (e.clientY - y) * (growsUp ? -1 : 1)
            resize(from.width + dx, from.height + dy)
          },
          (how) => {
            end.current = null
            popup.removeAttribute("data-resizing")
            if (how === "undo") Object.assign(popup.style, { width, height })
          }
        )
      }}
      onKeyDown={(event) => {
        const popup = popupRef.current
        if (!popup) return
        const box = popup.getBoundingClientRect()
        const step = 16
        const keys: Record<string, [number, number]> = {
          ArrowLeft: [growsLeft ? step : -step, 0],
          ArrowRight: [growsLeft ? -step : step, 0],
          ArrowUp: [0, growsUp ? step : -step],
          ArrowDown: [0, growsUp ? -step : step],
        }
        const delta = keys[event.key]
        if (!delta) return
        event.preventDefault()
        resize(box.width + delta[0], box.height + delta[1])
      }}
    />
  )
}

const FloatingPanelHeader = part("div", "pk-floating-panel-header", "flex shrink-0 flex-col")

function FloatingPanelTitle({ className, ...props }: FloatingPanelPrimitive.Title.Props) {
  return (
    <FloatingPanelPrimitive.Title
      data-slot="floating-panel-title"
      className={cn("pk-floating-panel-title pk-font-heading", className)}
      {...props}
    />
  )
}

function FloatingPanelDescription({ className, ...props }: FloatingPanelPrimitive.Description.Props) {
  return (
    <FloatingPanelPrimitive.Description
      data-slot="floating-panel-description"
      className={cn("pk-floating-panel-description", className)}
      {...props}
    />
  )
}

/** The panel's content: takes the height between the header and the footer and scrolls. */
function FloatingPanelBody({ className, ref, ...props }: React.ComponentProps<"div">) {
  // While its content overflows the body is a tab stop, so the keyboard can scroll it.
  const scrollRef = useScrollFocusable<HTMLDivElement>(props.tabIndex)
  const composedRef = useComposedRefs(scrollRef, ref)
  return (
    <div
      ref={composedRef}
      data-slot="floating-panel-body"
      className={cn("pk-floating-panel-body min-h-0 flex-1 overflow-y-auto", className)}
      {...props}
    />
  )
}

const FloatingPanelFooter = part("div", "pk-floating-panel-footer", "flex shrink-0 flex-wrap items-center")

export {
  FloatingPanel,
  FloatingPanelTrigger,
  FloatingPanelClose,
  FloatingPanelContent,
  FloatingPanelHeader,
  FloatingPanelTitle,
  FloatingPanelDescription,
  FloatingPanelBody,
  FloatingPanelFooter,
  type FloatingPanelPlacement,
}
