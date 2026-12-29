"use client"

import * as React from "react"
import { AlertDialog as AlertDialogPrimitive } from "@base-ui/react/alert-dialog"
import { useBlockScroll } from "../lib/block-scroll"
import { hasChildElement, useAncestorFlag, useModalStack } from "../lib/dom-flag"
import { initialFocusOutsideFooter } from "../lib/focus"
import { popupOfPage, portalOfPage, staysWithPage } from "../lib/page-overlays"
import { useReturnFocus } from "../lib/return-focus"
import { useStackRow } from "../lib/stack-row"
import { useComposedRefs } from "../lib/text"
import { cn } from "../lib/utils"

import { Button } from "./button"
import { useOpenAfterMount } from "../lib/presence"

const AlertDialogRoot = staysWithPage(AlertDialogPrimitive.Root)
const AlertDialogPopup = popupOfPage(AlertDialogPrimitive.Popup)
const PagePortal = portalOfPage(AlertDialogPrimitive.Portal)

function AlertDialog({ ...props }: AlertDialogPrimitive.Root.Props) {
  const open = useOpenAfterMount(props.open)
  return <AlertDialogRoot data-slot="alert-dialog" {...props} open={open} />
}

function AlertDialogTrigger({ ...props }: AlertDialogPrimitive.Trigger.Props) {
  return (
    <AlertDialogPrimitive.Trigger data-slot="alert-dialog-trigger" {...props} />
  )
}

function AlertDialogPortal({ ...props }: AlertDialogPrimitive.Portal.Props) {
  return (
    <PagePortal data-slot="alert-dialog-portal" {...props} />
  )
}

function AlertDialogOverlay({
  className,
  ...props
}: AlertDialogPrimitive.Backdrop.Props) {
  return (
    <AlertDialogPrimitive.Backdrop
      data-slot="alert-dialog-overlay"
      className={cn(
        "pk-alert-dialog-overlay fixed inset-0 isolate z-50",
        className
      )}
      {...props}
    />
  )
}

/**
 * Opens with focus on its first control outside the footer (DESIGN.md §Focus). An alert dialog
 * usually has controls only in its footer, and focus there means Enter right after opening
 * confirms; then the popup itself takes focus (it draws no ring) and Tab reaches the actions.
 */
function AlertDialogContent(
  allProps: AlertDialogPrimitive.Popup.Props & {
    size?: "default" | "sm"
  },
) {
  const { className, size = "default", children, ref, ...props } = allProps
  const popupRef = React.useRef<HTMLDivElement>(null)
  const overlayRef = React.useRef<HTMLDivElement>(null)
  const hasMedia = hasChildElement(children, (el) => el.type === AlertDialogMedia, true)
  const hasFooter = hasChildElement(children, (el) => el.type === AlertDialogFooter, true)
  const blockScrollRef = useBlockScroll()
  const modalStackRef = useModalStack(overlayRef)
  const composedRef = useComposedRefs(popupRef, ref, blockScrollRef, modalStackRef)
  const {
    initialFocus = () => {
      const popup = popupRef.current
      const target = initialFocusOutsideFooter(popup)
      if (popup && (target === true || target.closest('[data-slot$="-footer"]'))) return popup
      return target
    },
  } = props
  const { render, finalFocus } = useReturnFocus(popupRef, initialFocus)
  return (
    <AlertDialogPortal>
      <AlertDialogOverlay ref={overlayRef} />
      <AlertDialogPopup
        ref={composedRef}
        tabIndex={-1}
        initialFocus={initialFocus}
        render={render}
        data-slot="alert-dialog-content"
        data-size={size}
        data-has-media={hasMedia ? "" : undefined}
        data-has-footer={hasFooter ? "" : undefined}
        className={cn(
          "pk-alert-dialog-content group/alert-dialog-content fixed top-1/2 left-1/2 z-50 flex w-full flex-col -translate-x-1/2 -translate-y-1/2 outline-none",
          className
        )}
        {...props}
        finalFocus={props.finalFocus ?? finalFocus}
      >
        {children}
      </AlertDialogPopup>
    </AlertDialogPortal>
  )
}

function AlertDialogHeader(allProps: React.ComponentProps<"div">) {
  const { className, children, ...props } = allProps
  const hasMedia = hasChildElement(children, (el) => el.type === AlertDialogMedia, true)
  return (
    <div
      data-slot="alert-dialog-header"
      data-has-media={hasMedia ? "" : undefined}
      className={cn("pk-alert-dialog-header", className)}
      {...props}
    >
      {children}
    </div>
  )
}

function AlertDialogFooter(allProps: React.ComponentProps<"div">) {
  const { className, ref, ...props } = allProps
  const footerRef = React.useRef<HTMLDivElement>(null)
  const composedRef = useComposedRefs(footerRef, ref)
  useAncestorFlag(footerRef, '[data-slot="alert-dialog-content"]', "data-has-footer")
  useStackRow(footerRef)
  return (
    <div
      ref={composedRef}
      data-slot="alert-dialog-footer"
      className={cn(
        "pk-alert-dialog-footer flex flex-col-reverse gap-2 group-data-[size=sm]/alert-dialog-content:grid group-data-[size=sm]/alert-dialog-content:grid-cols-2 sm:flex-row sm:flex-wrap sm:justify-end sm:data-stacked:flex-col-reverse sm:data-stacked:flex-nowrap sm:data-stacked:items-stretch sm:data-stacked:*:mx-0",
        className
      )}
      {...props}
    />
  )
}

function AlertDialogMedia(allProps: React.ComponentProps<"div"> & { variant?: "default" | "destructive" }) {
  const { className, variant = "default", ref, ...props } = allProps
  const mediaRef = React.useRef<HTMLDivElement>(null)
  const composedRef = useComposedRefs(mediaRef, ref)
  useAncestorFlag(mediaRef, '[data-slot="alert-dialog-header"]', "data-has-media")
  useAncestorFlag(mediaRef, '[data-slot="alert-dialog-content"]', "data-has-media")
  return (
    <div
      ref={composedRef}
      data-slot="alert-dialog-media"
      data-variant={variant}
      className={cn("pk-alert-dialog-media", variant === "destructive" && "bg-destructive/10 text-destructive dark:bg-destructive/20", className)}
      {...props}
    />
  )
}

function AlertDialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Title>) {
  return (
    <AlertDialogPrimitive.Title
      data-slot="alert-dialog-title"
      className={cn("pk-alert-dialog-title pk-font-heading", className)}
      {...props}
    />
  )
}

function AlertDialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Description>) {
  return (
    <AlertDialogPrimitive.Description
      data-slot="alert-dialog-description"
      className={cn("pk-alert-dialog-description", className)}
      {...props}
    />
  )
}

function AlertDialogAction({
  className,
  ...props
}: React.ComponentProps<typeof Button>) {
  return (
    <Button
      data-slot="alert-dialog-action"
      className={cn("pk-alert-dialog-action", className)}
      {...props}
    />
  )
}

function AlertDialogCancel({
  className,
  variant = "outline",
  size = "default",
  ...props
}: AlertDialogPrimitive.Close.Props &
  Pick<React.ComponentProps<typeof Button>, "variant" | "size">) {
  return (
    <AlertDialogPrimitive.Close
      data-slot="alert-dialog-cancel"
      className={cn("pk-alert-dialog-cancel", className)}
      render={<Button variant={variant} size={size} />}
      {...props}
    />
  )
}

export {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogOverlay,
  AlertDialogPortal,
  AlertDialogTitle,
  AlertDialogTrigger,
}
