"use client"

import { XIcon } from "lucide-react"
import * as React from "react"
import { Dialog as SheetPrimitive } from "@base-ui/react/dialog"
import { hasChildElement, useAncestorFlag, useModalStack } from "../lib/dom-flag"
import { initialFocusOutsideFooter } from "../lib/focus"
import { popupOfPage, portalOfPage, staysWithPage } from "../lib/page-overlays"
import { useReturnFocus } from "../lib/return-focus"
import { useScrollFocusable } from "../lib/scroll"
import { useComposedRefs } from "../lib/text"
import { cn } from "../lib/utils"
import { useKitStrings } from "./kit-provider"

import { Button } from "./button"
import { useOpenAfterMount } from "../lib/presence"

const SheetRoot = staysWithPage(SheetPrimitive.Root)
const SheetPopup = popupOfPage(SheetPrimitive.Popup)
const PagePortal = portalOfPage(SheetPrimitive.Portal)

function Sheet({ ...props }: SheetPrimitive.Root.Props) {
  const open = useOpenAfterMount(props.open)
  return <SheetRoot data-slot="sheet" {...props} open={open} />
}

function SheetTrigger({ ...props }: SheetPrimitive.Trigger.Props) {
  return <SheetPrimitive.Trigger data-slot="sheet-trigger" {...props} />
}

function SheetClose({ ...props }: SheetPrimitive.Close.Props) {
  return <SheetPrimitive.Close data-slot="sheet-close" {...props} />
}

function SheetPortal({ ...props }: SheetPrimitive.Portal.Props) {
  return <PagePortal data-slot="sheet-portal" {...props} />
}

function SheetOverlay({ className, ...props }: SheetPrimitive.Backdrop.Props) {
  return (
    <SheetPrimitive.Backdrop
      data-slot="sheet-overlay"
      className={cn(
        "pk-sheet-overlay fixed inset-0 z-50",
        className
      )}
      {...props}
    />
  )
}

function SheetContent(
  allProps: SheetPrimitive.Popup.Props & {
    side?: "top" | "right" | "bottom" | "left"
    showCloseButton?: boolean
  },
) {
  const { className, children, side = "right", showCloseButton = true, ref, ...props } = allProps
  const t = useKitStrings()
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
        initialFocus={initialFocus}
        render={render}
        data-side={side}
        className={cn(
          "pk-sheet-content outline-none",
          className
        )}
        {...props}
        finalFocus={props.finalFocus ?? finalFocus}
      >
        {children}
        {showCloseButton && (
          <SheetPrimitive.Close
            data-slot="sheet-close"
            render={
              <Button
                variant="ghost"
                className="pk-sheet-close"
                size="icon-sm"
              />
            }
          >
            <XIcon />
            <span className="sr-only">{t.close}</span>
          </SheetPrimitive.Close>
        )}
      </SheetPopup>
    </SheetPortal>
  )
}

function SheetHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-header"
      className={cn("pk-sheet-header flex flex-col", className)}
      {...props}
    />
  )
}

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
function SheetFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-footer"
      className={cn("pk-sheet-footer mt-auto flex", className)}
      {...props}
    />
  )
}

function SheetTitle({ className, ...props }: SheetPrimitive.Title.Props) {
  return (
    <SheetPrimitive.Title
      data-slot="sheet-title"
      className={cn("pk-sheet-title pk-font-heading", className)}
      {...props}
    />
  )
}

function SheetDescription({
  className,
  ...props
}: SheetPrimitive.Description.Props) {
  return (
    <SheetPrimitive.Description
      data-slot="sheet-description"
      className={cn("pk-sheet-description", className)}
      {...props}
    />
  )
}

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
