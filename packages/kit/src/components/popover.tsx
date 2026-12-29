"use client"

import * as React from "react"
import { Popover as PopoverPrimitive } from "@base-ui/react/popover"
import { hasChildElement } from "../lib/dom-flag"
import { initialFocusInPopover } from "../lib/focus"
import { mediaHook } from "../lib/media"
import { closesWithPage, closingPopupOfPage, portalOfPage } from "../lib/page-overlays"
import { useHeightTween } from "../lib/presence"
import { part, type Of } from "../lib/part"
import { backFromPopover, goalOf, useCloseFocus } from "../lib/return-focus"
import { useComposedRefs } from "../lib/text"
import { cn } from "../lib/utils"

/** A popover without a title or a name of its own is named after its trigger. */
function popoverNaming() {
  const state: { triggerId?: string; titled: boolean } = { titled: false }
  const listeners = new Set<() => void>()
  return {
    fallbackId: () => (state.titled ? undefined : state.triggerId),
    set(next: Partial<typeof state>) {
      Object.assign(state, next)
      for (const heard of listeners) heard()
    },
    subscribe(heard: () => void) {
      listeners.add(heard)
      return () => listeners.delete(heard)
    },
  }
}
const UNNAMED = popoverNaming()
const PopoverNaming = React.createContext<ReturnType<typeof popoverNaming> | null>(null)

const POPUP_COLLISION_PADDING = 16

const useNarrow = mediaHook("(max-width: 39.99rem)")

const PopupAnchorContext = React.createContext<React.RefObject<HTMLElement | null> | null>(null)

/**
 * Popups opened inside it (a Popover, DropdownMenu, Select or Combobox content) take the footprint of
 * `anchor` on a phone (below `sm`): they open above it, as wide as it, whichever control opened them.
 * PromptInputFooter provides the composer. A popup opened from inside one of those (a submenu) is not
 * affected.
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
 * Where a kit popup stands: at its trigger, or on a phone in a PopupAnchorProvider at the provider's
 * element, as wide as it (`data-anchor-footprint`).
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
  const narrow = useNarrow()
  if (!anchor || !narrow) return { placement, collisionPadding, anchor: undefined, footprint: undefined }
  return {
    placement: { side: "top", align: "start", alignOffset: 0 } as PopupPlacement,
    collisionPadding: { top: POPUP_COLLISION_PADDING, bottom: POPUP_COLLISION_PADDING, left: 0, right: 0 },
    anchor,
    footprint: "",
  }
}

const PopoverRoot = closesWithPage(PopoverPrimitive.Root)
const PagePortal = portalOfPage(PopoverPrimitive.Portal)
const PagePopup = closingPopupOfPage(PopoverPrimitive.Popup)

function Popover({ ...props }: PopoverPrimitive.Root.Props) {
  const [naming] = React.useState(popoverNaming)
  return (
    <PopoverNaming.Provider value={naming}>
      <PopoverRoot data-slot="popover" {...props} />
    </PopoverNaming.Provider>
  )
}

function PopoverTrigger({ ref, ...props }: PopoverPrimitive.Trigger.Props) {
  const naming = React.useContext(PopoverNaming)
  const record = React.useCallback(
    (node: HTMLElement | null) => {
      if (node) naming?.set({ triggerId: node.id || undefined })
    },
    [naming]
  )
  return <PopoverPrimitive.Trigger ref={useComposedRefs(ref, record)} data-slot="popover-trigger" {...props} />
}

function PopoverContent({
  className,
  align = "center",
  alignOffset = 0,
  side = "bottom",
  sideOffset = 4,
  collisionPadding,
  collisionAvoidance,
  animateSize,
  variant = "default",
  anchor,
  finalFocus,
  ref,
  children,
  ...props
}: PopoverPrimitive.Popup.Props &
  Pick<
    PopoverPrimitive.Positioner.Props,
    "align" | "alignOffset" | "side" | "sideOffset" | "collisionPadding" | "collisionAvoidance" | "anchor"
  > & {
    /** While open, glide to a new height when the content changes it, instead of jumping. */
    animateSize?: boolean
    /** `surface`: a ground that cards stand out from, for a popover that holds some. */
    variant?: "default" | "surface"
  }) {
  const popupRef = React.useRef<HTMLDivElement>(null)
  // The popup mounts only while open, so the tween follows the node, not the ref.
  const [sized, setSized] = React.useState<HTMLDivElement | null>(null)
  useHeightTween(animateSize ? sized : null)
  const composedRef = useComposedRefs(ref, popupRef, animateSize ? setSized : undefined)
  const isNamed =
    props["aria-label"] !== undefined ||
    props["aria-labelledby"] !== undefined ||
    hasChildElement(children, (el) => el.type === PopoverTitle, true)
  const naming = React.useContext(PopoverNaming)
  const { subscribe, fallbackId } = (!isNamed && naming) || UNNAMED
  const triggerId = React.useSyncExternalStore(subscribe, fallbackId, UNNAMED.fallbackId)
  const position = usePopupPlacement({ align, alignOffset, side }, collisionPadding)
  // A button that a function names stands in for the popover's own, under the same rule.
  const focus = useCloseFocus(popupRef, (by) => {
    const named = goalOf(finalFocus, by)
    const isOwn = named === true || (named instanceof HTMLElement && named.matches("[aria-haspopup]"))
    if (!isOwn || !(finalFocus === undefined || typeof finalFocus === "function")) return named
    const to = backFromPopover(popupRef.current)
    return to === true ? named : to
  })
  return (
    <PagePortal>
      <PopoverPrimitive.Positioner
        {...position.placement}
        sideOffset={sideOffset}
        collisionPadding={position.collisionPadding}
        collisionAvoidance={collisionAvoidance}
        anchor={position.anchor ?? anchor}
        className="isolate z-50"
      >
        <PagePopup
          ref={composedRef}
          data-slot="popover-content"
          data-anchor-footprint={position.footprint}
          {...focus}
          className={cn(
            "pk-popover-content z-50 max-w-(--available-width) origin-(--transform-origin) outline-hidden",
            variant === "surface" && "bg-surface",
            className
          )}
          {...(triggerId !== undefined && { "aria-labelledby": triggerId })}
          {...props}
          initialFocus={props.initialFocus ?? ((openType) => initialFocusInPopover(popupRef.current, openType))}
        >
          <PopupAnchorReset>{children}</PopupAnchorReset>
        </PagePopup>
      </PopoverPrimitive.Positioner>
    </PagePortal>
  )
}

/**
 * The column at the side of a wide popup that chooses what the rest shows, such as the providers
 * beside their models: the sidebar's ground, a little lifted in the dark, with its quiet text and its
 * wash under the pointer. The chosen one is a ghost Button with `aria-current`, or with `aria-selected`
 * in a tablist.
 */
const PopupSide = part(
  "div",
  "pk-popup-side",
  // ui-allow hand-color: in the dark halfway between the sidebar and the popup; no name has that
  "bg-[light-dark(var(--sidebar),color-mix(in_oklab,var(--sidebar),var(--popover)))] [--accent:var(--sidebar-accent)] [--muted-foreground:var(--sidebar-muted-foreground)] [&_.pk-button-variant-ghost:not([aria-selected=true],[aria-current])]:hover:bg-sidebar-accent/50",
)

const PopoverHeader = part("div", "pk-popover-header")

function PopoverTitle({ className, ...props }: PopoverPrimitive.Title.Props) {
  const naming = React.useContext(PopoverNaming)
  React.useLayoutEffect(() => {
    naming?.set({ titled: true })
    return () => naming?.set({ titled: false })
  }, [naming])
  return (
    <PopoverPrimitive.Title
      data-slot="popover-title"
      className={cn("pk-popover-title", className)}
      {...props}
    />
  )
}

const PopoverDescription: Of<PopoverPrimitive.Description.Props> = part(PopoverPrimitive.Description, "pk-popover-description")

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
  PopupSide,
  usePopupPlacement,
}
