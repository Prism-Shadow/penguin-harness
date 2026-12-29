"use client"

import * as React from "react"
import { Drawer as DrawerPrimitive } from "@base-ui/react/drawer"
import { popupOfPage, portalOfPage, staysWithPage } from "../lib/page-overlays"
import { useReturnFocus } from "../lib/return-focus"
import { useScrollFocusable } from "../lib/scroll"
import { useComposedRefs } from "../lib/text"
import { cn } from "../lib/utils"

type DrawerContextProps = {
  hasSnapPoints: boolean
  modal: DrawerPrimitive.Root.Props["modal"]
  showSwipeHandle: boolean
  swipeDirection: NonNullable<DrawerPrimitive.Root.Props["swipeDirection"]>
}

const DrawerContext = React.createContext<DrawerContextProps | null>(null)

function useDrawer() {
  const context = React.useContext(DrawerContext)

  if (!context) {
    throw new Error("useDrawer must be used within a Drawer.")
  }

  return context
}

const DrawerRoot = staysWithPage(DrawerPrimitive.Root)
const DrawerPopup = popupOfPage(DrawerPrimitive.Popup)
const PagePortal = portalOfPage(DrawerPrimitive.Portal)

function Drawer({
  modal = true,
  showSwipeHandle = false,
  snapPoints,
  swipeDirection = "down",
  ...props
}: DrawerPrimitive.Root.Props & {
  showSwipeHandle?: boolean
}) {
  const hasSnapPoints = snapPoints != null && snapPoints.length > 0
  const contextValue = React.useMemo(
    () => ({ hasSnapPoints, modal, showSwipeHandle, swipeDirection }),
    [hasSnapPoints, modal, showSwipeHandle, swipeDirection]
  )

  return (
    <DrawerContext.Provider value={contextValue}>
      <DrawerRoot
        data-slot="drawer"
        modal={modal}
        snapPoints={snapPoints}
        swipeDirection={swipeDirection}
        {...props}
      />
    </DrawerContext.Provider>
  )
}

function DrawerTrigger({ ...props }: DrawerPrimitive.Trigger.Props) {
  return <DrawerPrimitive.Trigger data-slot="drawer-trigger" {...props} />
}

function DrawerPortal({ ...props }: DrawerPrimitive.Portal.Props) {
  return <PagePortal data-slot="drawer-portal" {...props} />
}

function DrawerClose({ ...props }: DrawerPrimitive.Close.Props) {
  return <DrawerPrimitive.Close data-slot="drawer-close" {...props} />
}

function DrawerOverlay({
  className,
  ...props
}: DrawerPrimitive.Backdrop.Props) {
  return (
    <DrawerPrimitive.Backdrop
      data-slot="drawer-overlay"
      className={cn(
        "pk-drawer-overlay fixed inset-0 z-50 min-h-dvh opacity-[max(var(--drawer-overlay-min-opacity,0),calc(1-var(--drawer-swipe-progress)))] transition-opacity duration-(--duration-spring-effects-default) ease-(--ease-spring-effects-default) select-none data-ending-style:pointer-events-none data-ending-style:opacity-0 data-ending-style:duration-(--duration-spring-effects-fast) data-ending-style:ease-(--ease-spring-effects-fast) data-snap-points:[--drawer-overlay-min-opacity:0.5] data-starting-style:opacity-0 data-swiping:duration-0 supports-[-webkit-touch-callout:none]:absolute",
        className
      )}
      {...props}
    />
  )
}

function DrawerSwipeHandle({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="drawer-swipe-handle"
      aria-hidden="true"
      className={cn(
        "pk-drawer-swipe-handle relative z-10 flex shrink-0 cursor-grab transition-opacity duration-(--duration-spring-effects-default) ease-(--ease-spring-effects-default) group-data-nested-drawer-open/drawer-popup:opacity-0 group-data-nested-drawer-swiping/drawer-popup:opacity-100 group-data-[swipe-direction=left]/drawer-popup:order-last group-data-[swipe-direction=up]/drawer-popup:order-last active:cursor-grabbing",
        className
      )}
      {...props}
    />
  )
}

function DrawerContent({
  className,
  children,
  ref,
  ...props
}: DrawerPrimitive.Popup.Props) {
  const { hasSnapPoints, modal, showSwipeHandle, swipeDirection } = useDrawer()
  const swipeAxis =
    swipeDirection === "down" || swipeDirection === "up" ? "y" : "x"
  const popupRef = React.useRef<HTMLDivElement>(null)
  const composedRef = useComposedRefs(popupRef, ref)
  const { render, finalFocus } = useReturnFocus(popupRef, props.initialFocus)

  return (
    <DrawerPortal data-slot="drawer-portal">
      {modal === true && (
        <DrawerOverlay data-snap-points={hasSnapPoints ? "" : undefined} />
      )}
      <DrawerPrimitive.Viewport
        data-slot="drawer-viewport"
        data-modal={modal}
        className="pointer-events-none fixed inset-0 z-50 select-none data-[modal=true]:pointer-events-auto"
      >
        <DrawerPopup
          ref={composedRef}
          data-slot="drawer-popup"
          render={render}
          data-swipe-axis={swipeAxis}
          data-snap-points={hasSnapPoints ? "" : undefined}
          className={cn(
            // Base. Where it stands, how it is stacked and moved: the recipe's variables.
            "pk-drawer-popup group/drawer-popup pointer-events-auto fixed z-50 m-(--drawer-inset,0px) flex h-(--drawer-content-height) max-h-(--drawer-content-max-height,none) min-h-0 w-(--drawer-content-width,auto) flex-col duration-(--duration-spring-spatial-default) ease-(--ease-spring-spatial-default) will-change-transform outline-none select-none",
            // Nested.
            "data-nested-drawer-open:overflow-hidden",
            // Transitions.
            "data-ending-style:duration-(--duration-spring-spatial-fast) data-ending-style:ease-(--ease-spring-spatial-fast) data-nested-drawer-swiping:duration-0 data-swiping:duration-0",
            // Released by a swipe: it leaves on the iOS sheet curve, which starts at speed, so the
            // drawer carries on at the finger's pace instead of stalling as a spring from rest would;
            // a harder flick shortens it (Base UI's --drawer-swipe-strength).
            "data-swipe-dismiss:data-ending-style:duration-[calc(var(--drawer-swipe-strength)*var(--duration-drawer-exit))] data-swipe-dismiss:data-ending-style:ease-(--ease-drawer) data-ending-style:data-swiping:duration-[calc(var(--drawer-swipe-strength)*var(--duration-drawer-exit))] data-ending-style:data-swiping:ease-(--ease-drawer) data-ending-style:data-nested-drawer-swiping:duration-[calc(var(--drawer-swipe-strength)*var(--duration-drawer-exit))] data-ending-style:data-nested-drawer-swiping:ease-(--ease-drawer)",
            // Axis.
            "data-[swipe-axis=y]:inset-x-0 data-[swipe-axis=y]:data-nested-drawer-open:h-(--stack-height) data-[swipe-axis=x]:inset-y-0 data-[swipe-axis=x]:flex-row",
            // Direction.
            "data-[swipe-direction=down]:bottom-0 data-[swipe-direction=up]:top-0 data-[swipe-direction=left]:left-0 data-[swipe-direction=right]:right-0",
            className
          )}
          {...props}
          finalFocus={props.finalFocus ?? finalFocus}
        >
          {showSwipeHandle && <DrawerSwipeHandle />}
          <DrawerPrimitive.Content
            data-slot="drawer-content"
            className={cn(
              "pk-drawer-content-base flex min-h-0 flex-1 flex-col overflow-hidden overscroll-contain rounded-[inherit] transition-opacity duration-(--duration-spring-effects-default) ease-(--ease-spring-effects-default) select-text group-data-nested-drawer-open/drawer-popup:opacity-0 group-data-nested-drawer-swiping/drawer-popup:opacity-100 group-data-swiping/drawer-popup:select-none"
            )}
          >
            {children}
          </DrawerPrimitive.Content>
        </DrawerPopup>
      </DrawerPrimitive.Viewport>
    </DrawerPortal>
  )
}

function DrawerHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="drawer-header"
      className={cn(
        "pk-drawer-header-base flex shrink-0 flex-col group-data-[swipe-axis=y]/drawer-popup:text-center",
        className
      )}
      {...props}
    />
  )
}

/**
 * The part of a drawer between its header and its footer: 16px from each, and the one part that
 * scrolls when the content is taller than the drawer. A hairline marks an edge that hides content, and
 * while it overflows it is a tab stop, so the keyboard can scroll it.
 */
function DrawerBody({ className, ref, ...props }: React.ComponentProps<"div">) {
  const scrollRef = useScrollFocusable<HTMLDivElement>(props.tabIndex)
  const composedRef = useComposedRefs(scrollRef, ref)
  return (
    <div
      ref={composedRef}
      data-slot="drawer-body"
      className={cn("pk-drawer-body", className)}
      {...props}
    />
  )
}

function DrawerFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="drawer-footer"
      className={cn(
        "pk-drawer-footer-base mt-auto flex shrink-0 flex-col",
        className
      )}
      {...props}
    />
  )
}

function DrawerTitle({ className, ...props }: DrawerPrimitive.Title.Props) {
  return (
    <DrawerPrimitive.Title
      data-slot="drawer-title"
      className={cn("pk-drawer-title pk-font-heading", className)}
      {...props}
    />
  )
}

function DrawerDescription({
  className,
  ...props
}: DrawerPrimitive.Description.Props) {
  return (
    <DrawerPrimitive.Description
      data-slot="drawer-description"
      className={cn("pk-drawer-description text-balance", className)}
      {...props}
    />
  )
}

export {
  Drawer,
  DrawerPortal,
  DrawerOverlay,
  DrawerSwipeHandle,
  DrawerTrigger,
  DrawerClose,
  DrawerContent,
  DrawerHeader,
  DrawerBody,
  DrawerFooter,
  DrawerTitle,
  DrawerDescription,
}
