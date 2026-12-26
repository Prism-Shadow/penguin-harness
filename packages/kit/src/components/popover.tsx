"use client"

import * as React from "react"
import { Popover as PopoverPrimitive } from "@base-ui/react/popover"
import { hasChildElement } from "../lib/dom-flag"
import { initialFocusInPopover } from "../lib/focus"
import { part } from "../lib/part"
import { closesWithPage, closingPopupOfPage, portalOfPage } from "../lib/page-overlays"
import { useHeightTween } from "../lib/presence"
import { backFromPopover, goalOf, useCloseFocus } from "../lib/return-focus"
import { useComposedRefs } from "../lib/text"
import { cn } from "../lib/utils"

interface PopoverNamingStore {
  getFallbackId: () => string | undefined
  setTriggerId: (id: string | undefined) => void
  setTitled: (titled: boolean) => void
  subscribe: (fn: () => void) => () => void
}
const PopoverNaming = React.createContext<PopoverNamingStore | null>(null)

const POPUP_COLLISION_PADDING = 16

const NARROW_QUERY = "(max-width: 39.99rem)"
let narrowMatchMedia: typeof window.matchMedia | null = null
let narrowMql: MediaQueryList | null = null
const narrowListeners = new Set<() => void>()
function onNarrowChange() {
  for (const fn of narrowListeners) fn()
}
function getNarrowMql(): MediaQueryList | null {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return null
  if (narrowMatchMedia !== window.matchMedia) {
    narrowMql?.removeEventListener("change", onNarrowChange)
    narrowMatchMedia = window.matchMedia
    narrowMql = window.matchMedia(NARROW_QUERY)
    if (narrowListeners.size > 0) narrowMql.addEventListener("change", onNarrowChange)
  }
  return narrowMql
}

function subscribeNarrow(onChange: () => void) {
  const mql = getNarrowMql()
  if (!mql) return () => {}
  if (narrowListeners.size === 0) mql.addEventListener("change", onNarrowChange)
  narrowListeners.add(onChange)
  return () => {
    narrowListeners.delete(onChange)
    if (narrowListeners.size === 0) narrowMql?.removeEventListener("change", onNarrowChange)
  }
}

function isNarrow() {
  return getNarrowMql()?.matches ?? false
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

const NOOP_SUBSCRIBE = () => () => {}
const EMPTY_ID = () => undefined

const PopoverRoot = closesWithPage(PopoverPrimitive.Root)
const PagePortal = portalOfPage(PopoverPrimitive.Portal)
const PagePopup = closingPopupOfPage(PopoverPrimitive.Popup)

function Popover({ ...props }: PopoverPrimitive.Root.Props) {
  const storeRef = React.useRef<PopoverNamingStore | null>(null)
  if (!storeRef.current) {
    let triggerId: string | undefined
    let titled = false
    const listeners = new Set<() => void>()
    const notify = () => {
      for (const fn of listeners) fn()
    }
    storeRef.current = {
      getFallbackId: () => (titled ? undefined : triggerId),
      setTriggerId: (id) => {
        if (id === triggerId) return
        triggerId = id
        notify()
      },
      setTitled: (next) => {
        if (next === titled) return
        titled = next
        notify()
      },
      subscribe: (fn) => {
        listeners.add(fn)
        return () => listeners.delete(fn)
      },
    }
  }
  return (
    <PopoverNaming.Provider value={storeRef.current}>
      <PopoverRoot data-slot="popover" {...props} />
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
  const naming = React.useContext(PopoverNaming)
  const hasExplicitName =
    props["aria-label"] !== undefined ||
    props["aria-labelledby"] !== undefined ||
    hasChildElement(children, (el) => el.type === PopoverTitle, true)
  const fallbackId = React.useSyncExternalStore(
    naming && !hasExplicitName ? naming.subscribe : NOOP_SUBSCRIBE,
    naming && !hasExplicitName ? naming.getFallbackId : EMPTY_ID,
    EMPTY_ID
  )
  const fallbackName = fallbackId !== undefined ? { "aria-labelledby": fallbackId } : null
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
          initialFocus={(openType) => initialFocusInPopover(popupRef.current, openType)}
          {...focus}
          className={cn(
            "pk-popover-content z-50 max-w-(--available-width) origin-(--transform-origin) outline-hidden",
            variant === "surface" && "bg-surface",
            className
          )}
          {...fallbackName}
          {...props}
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
  PopupSide,
  usePopupPlacement,
}
