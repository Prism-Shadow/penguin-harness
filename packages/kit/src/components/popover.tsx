"use client"

import * as React from "react"
import { Popover as PopoverPrimitive } from "@base-ui/react/popover"
import { initialFocusInPopover } from "../lib/focus"
import { useComposedRefs } from "../lib/text"
import { cn } from "../lib/utils"

/** What names a popover's popup: its PopoverTitle when it has one, else its trigger. */
interface PopoverNamingContext {
  triggerId: string | undefined
  titled: boolean
  setTriggerId: (id: string | undefined) => void
  setTitled: (titled: boolean) => void
}
const PopoverNaming = React.createContext<PopoverNamingContext | null>(null)

/**
 * The space a popup keeps from the viewport's edges (Base UI's `collisionPadding`): 16px, the page
 * gutter, for every kit popup (Popover, DropdownMenu, Select, Combobox), so none comes within a
 * gutter of the screen edge. Pass `collisionPadding` to a content part to change it.
 */
const POPUP_COLLISION_PADDING = 16

/** Below `sm` (40rem): a phone, where a footer's popups take the footer's container's edges. */
const NARROW_QUERY = "(max-width: 39.99rem)"

function subscribeNarrow(onChange: () => void) {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {}
  const query = window.matchMedia(NARROW_QUERY)
  query.addEventListener("change", onChange)
  return () => query.removeEventListener("change", onChange)
}

function isNarrow() {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(NARROW_QUERY).matches
}

const PopupAnchorContext = React.createContext<React.RefObject<HTMLElement | null> | null>(null)

/**
 * Popups opened inside it (a Popover, DropdownMenu, Select or Combobox content) take the footprint
 * of `anchor` on a phone (below `sm`): they open above it, as wide as it, on its inline edges,
 * whichever control opened them. PromptInputFooter provides the composer, so the toolbar's menus
 * and pickers share one footprint on a phone. From `sm` up they stay on their trigger. A popup
 * opened from inside one of those popups (a submenu) is not affected.
 */
function PopupAnchorProvider({
  anchor,
  children,
}: {
  anchor: React.RefObject<HTMLElement | null>
  children?: React.ReactNode
}) {
  return <PopupAnchorContext.Provider value={anchor}>{children}</PopupAnchorContext.Provider>
}

/** Stops a PopupAnchorProvider at a popup's edge, so what opens from inside it keeps its trigger. */
function PopupAnchorReset({ children }: { children?: React.ReactNode }) {
  return <PopupAnchorContext.Provider value={null}>{children}</PopupAnchorContext.Provider>
}

/**
 * The positioner props of a kit popup: the 16px collision padding, or, inside a
 * PopupAnchorProvider on a phone, the provider's element as the anchor with the popup on its inline
 * edges (`data-anchor-footprint` on the popup sets its width to the anchor's).
 */
type PopupPlacement = Pick<PopoverPrimitive.Positioner.Props, "side" | "align" | "alignOffset">

type PopupCollisionPadding = PopoverPrimitive.Positioner.Props["collisionPadding"]

interface PopupPosition {
  placement: PopupPlacement
  collisionPadding: PopupCollisionPadding
  anchor: React.RefObject<HTMLElement | null> | undefined
  footprint: "" | undefined
}

function usePopupPlacement(
  placement: PopupPlacement,
  collisionPadding: PopupCollisionPadding = POPUP_COLLISION_PADDING
): PopupPosition {
  const anchor = React.useContext(PopupAnchorContext)
  const narrow = React.useSyncExternalStore(subscribeNarrow, isNarrow, () => false)
  if (!anchor || !narrow) return { placement, collisionPadding, anchor: undefined, footprint: undefined }
  return {
    placement: { side: "top", align: "start", alignOffset: 0 } as PopupPlacement,
    collisionPadding: { top: POPUP_COLLISION_PADDING, bottom: POPUP_COLLISION_PADDING, left: 0, right: 0 },
    anchor,
    footprint: "",
  }
}

function Popover({ ...props }: PopoverPrimitive.Root.Props) {
  const [triggerId, setTriggerId] = React.useState<string>()
  const [titled, setTitled] = React.useState(false)
  const naming = React.useMemo(
    () => ({ triggerId, titled, setTriggerId, setTitled }),
    [triggerId, titled]
  )
  return (
    <PopoverNaming.Provider value={naming}>
      <PopoverPrimitive.Root data-slot="popover" {...props} />
    </PopoverNaming.Provider>
  )
}

function PopoverTrigger({ ref, ...props }: PopoverPrimitive.Trigger.Props) {
  const naming = React.useContext(PopoverNaming)
  const setTriggerId = naming?.setTriggerId
  const record = React.useCallback(
    (node: HTMLElement | null) => {
      if (node) setTriggerId?.(node.id || undefined)
    },
    [setTriggerId]
  )
  const composedRef = useComposedRefs(ref, record)
  return <PopoverPrimitive.Trigger ref={composedRef} data-slot="popover-trigger" {...props} />
}

function PopoverContent({
  className,
  align = "center",
  alignOffset = 0,
  side = "bottom",
  sideOffset = 4,
  collisionPadding,
  ref,
  children,
  ...props
}: PopoverPrimitive.Popup.Props &
  Pick<
    PopoverPrimitive.Positioner.Props,
    "align" | "alignOffset" | "side" | "sideOffset" | "collisionPadding"
  >) {
  const popupRef = React.useRef<HTMLDivElement>(null)
  const composedRef = useComposedRefs(ref, popupRef)
  const naming = React.useContext(PopoverNaming)
  // A popup is a dialog and needs a name. A PopoverTitle names it (Base UI wires that); without
  // one, and without an aria-label, it takes its trigger's name, so a screen reader never
  // announces a bare "dialog".
  const fallbackName =
    props["aria-label"] === undefined &&
    props["aria-labelledby"] === undefined &&
    naming !== null &&
    !naming.titled &&
    naming.triggerId !== undefined
      ? { "aria-labelledby": naming.triggerId }
      : null
  const position = usePopupPlacement({ align, alignOffset, side }, collisionPadding)
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Positioner
        {...position.placement}
        sideOffset={sideOffset}
        collisionPadding={position.collisionPadding}
        anchor={position.anchor}
        className="isolate z-50"
      >
        <PopoverPrimitive.Popup
          ref={composedRef}
          data-slot="popover-content"
          data-anchor-footprint={position.footprint}
          initialFocus={(openType) => initialFocusInPopover(popupRef.current, openType)}
          className={cn(
            "pk-popover-content z-50 w-72 origin-(--transform-origin) outline-hidden",
            className
          )}
          {...fallbackName}
          {...props}
        >
          <PopupAnchorReset>{children}</PopupAnchorReset>
        </PopoverPrimitive.Popup>
      </PopoverPrimitive.Positioner>
    </PopoverPrimitive.Portal>
  )
}

function PopoverHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="popover-header"
      className={cn("pk-popover-header", className)}
      {...props}
    />
  )
}

function PopoverTitle({ className, ...props }: PopoverPrimitive.Title.Props) {
  const setTitled = React.useContext(PopoverNaming)?.setTitled
  React.useLayoutEffect(() => {
    setTitled?.(true)
    return () => setTitled?.(false)
  }, [setTitled])
  return (
    <PopoverPrimitive.Title
      data-slot="popover-title"
      className={cn("pk-popover-title", className)}
      {...props}
    />
  )
}

function PopoverDescription({
  className,
  ...props
}: PopoverPrimitive.Description.Props) {
  return (
    <PopoverPrimitive.Description
      data-slot="popover-description"
      className={cn("pk-popover-description", className)}
      {...props}
    />
  )
}

export {
  POPUP_COLLISION_PADDING,
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
  PopupAnchorProvider,
  PopupAnchorReset,
  usePopupPlacement,
}
