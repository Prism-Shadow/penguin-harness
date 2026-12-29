"use client"

import * as React from "react"
import { Dialog as SheetPrimitive } from "@base-ui/react/dialog"
import { hasChildElement, useAncestorFlag, useModalStack } from "../lib/dom-flag"
import { initialFocusOutsideFooter } from "../lib/focus"
import { popupOfPage, portalOfPage } from "../lib/page-overlays"
import { part, slotted, type Of } from "../lib/part"
import { useReturnFocus } from "../lib/return-focus"
import { useScrollFocusable } from "../lib/scroll"
import { useComposedRefs } from "../lib/text"
import { cn } from "../lib/utils"
import { CornerClose, windowRoot } from "../lib/window-parts"


const SheetPopup = popupOfPage(SheetPrimitive.Popup)
const PagePortal = portalOfPage(SheetPrimitive.Portal)

const Sheet: Of<SheetPrimitive.Root.Props> = windowRoot(SheetPrimitive.Root, "sheet")

const SheetTrigger: Of<SheetPrimitive.Trigger.Props> = slotted(SheetPrimitive.Trigger, "sheet-trigger")
const SheetClose: Of<SheetPrimitive.Close.Props> = slotted(SheetPrimitive.Close, "sheet-close")
const SheetPortal: Of<SheetPrimitive.Portal.Props> = slotted(PagePortal, "sheet-portal")
const SheetOverlay: Of<SheetPrimitive.Backdrop.Props> = part(SheetPrimitive.Backdrop, "pk-sheet-overlay", "fixed inset-0 z-50")

function SheetContent(
  allProps: SheetPrimitive.Popup.Props & {
    side?: "top" | "right" | "bottom" | "left"
    showCloseButton?: boolean
  },
) {
  const { className, children, side = "right", showCloseButton = true, ref, ...props } = allProps
  const popupRef = React.useRef<HTMLDivElement>(null)
  const overlayRef = React.useRef<HTMLDivElement>(null)
  const hasBody = hasChildElement(children, (el) => el.type === SheetBody)
  const modalStackRef = useModalStack(overlayRef)
  const composedRef = useComposedRefs(popupRef, ref, modalStackRef)
  const { initialFocus = () => initialFocusOutsideFooter(popupRef.current) } = props
  const { render, finalFocus } = useReturnFocus(popupRef, initialFocus, props.initialFocus === undefined)
  return (
    <SheetPortal>
      <SheetOverlay ref={overlayRef} />
      <SheetPopup
        ref={composedRef}
        tabIndex={showCloseButton ? -1 : undefined}
        data-slot="sheet-content"
        data-has-close={showCloseButton ? "" : undefined}
        data-has-body={hasBody ? "" : undefined}
        render={render}
        data-side={side}
        className={cn(
          "pk-sheet-content outline-none",
          className
        )}
        {...props}
        initialFocus={initialFocus}
        finalFocus={props.finalFocus ?? finalFocus}
      >
        {children}
        {showCloseButton && <CornerClose as={SheetPrimitive.Close} recipe="pk-sheet-close" />}
      </SheetPopup>
    </SheetPortal>
  )
}

const SheetHeader = part("div", "pk-sheet-header", "flex flex-col")

/**
 * The part of a sheet that scrolls: put everything between SheetHeader and SheetFooter in it, and
 * the header and the footer stay where they are while this scrolls between them. A hairline
 * marks an edge that hides content, and while it overflows it is a tab stop for the keyboard.
 */
function SheetBody(allProps: React.ComponentProps<"div">) {
  const { className, ref, ...props } = allProps
  const scrollRef = useScrollFocusable<HTMLDivElement>(props.tabIndex)
  const localRef = React.useRef<HTMLDivElement>(null)
  const composedRef = useComposedRefs(scrollRef, localRef, ref)
  useAncestorFlag(localRef, '[data-slot="sheet-content"]', "data-has-body")
  return (
    <div
      ref={composedRef}
      data-slot="sheet-body"
      className={cn("pk-sheet-body", className)}
      {...props}
    />
  )
}

/**
 * The sheet's actions, at its bottom edge. In a left or right sheet they stack at the sheet's full
 * width; in a top or bottom sheet, which spans the window, they sit in a row at the trailing edge
 * at their own width.
 */
const SheetFooter = part("div", "pk-sheet-footer", "mt-auto flex")
const SheetTitle: Of<SheetPrimitive.Title.Props> = part(SheetPrimitive.Title, "pk-sheet-title", "pk-font-heading")
const SheetDescription: Of<SheetPrimitive.Description.Props> = part(SheetPrimitive.Description, "pk-sheet-description")

export {
  Sheet,
  SheetTrigger,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetBody,
  SheetFooter,
  SheetTitle,
  SheetDescription,
}
