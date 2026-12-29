"use client"

import * as React from "react"
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog"
import { useBlockScroll } from "../lib/block-scroll"
import { hasChildElement, incrementFlag, useAncestorFlag, useModalStack } from "../lib/dom-flag"
import { initialFocusOutsideFooter } from "../lib/focus"
import { onContentSize } from "../lib/observe-size"
import { popupOfPage, portalOfPage } from "../lib/page-overlays"
import { part, slotted, type Of } from "../lib/part"
import { useReturnFocus } from "../lib/return-focus"
import { syncScrollFade } from "../lib/scroll"
import { useStackRow } from "../lib/stack-row"
import { useComposedRefs } from "../lib/text"
import { cn } from "../lib/utils"
import { CornerClose, windowRoot } from "../lib/window-parts"
import { useKitStrings } from "./kit-provider"

import { Button } from "./button"

const DialogPopup = popupOfPage(DialogPrimitive.Popup)
const PagePortal = portalOfPage(DialogPrimitive.Portal)

const Dialog: Of<DialogPrimitive.Root.Props> = windowRoot(DialogPrimitive.Root, "dialog")

const DialogTrigger: Of<DialogPrimitive.Trigger.Props> = slotted(DialogPrimitive.Trigger, "dialog-trigger")
const DialogPortal: Of<DialogPrimitive.Portal.Props> = slotted(PagePortal, "dialog-portal")
const DialogClose: Of<DialogPrimitive.Close.Props> = slotted(DialogPrimitive.Close, "dialog-close")
const DialogOverlay: Of<DialogPrimitive.Backdrop.Props> = part(DialogPrimitive.Backdrop, "pk-dialog-overlay", "fixed inset-0 isolate z-50")

function DialogContent(
  allProps: DialogPrimitive.Popup.Props & {
    showCloseButton?: boolean
    /**
     * `"center"` (the default) centres the dialog in the viewport. `"top"` pins its top edge
     * (12% of the viewport down, at least 1rem) so only the bottom edge moves when its height
     * changes: use it for a dialog with tabs or a segmented control whose panels differ in height,
     * so the tab strip stays under the pointer.
     */
    placement?: "center" | "top"
  },
) {
  const { className, children, showCloseButton = true, placement = "center", ref, ...props } = allProps
  const popupRef = React.useRef<HTMLDivElement>(null)
  const overlayRef = React.useRef<HTMLDivElement>(null)
  const isCommand = typeof className === "string" && className.includes("pk-command-dialog")
  const hasBody = hasChildElement(children, (el) => el.type === DialogBody, true)
  const hasFooter = hasChildElement(children, (el) => el.type === DialogFooter, true)
  const blockScrollRef = useBlockScroll()
  const modalStackRef = useModalStack(overlayRef, !isCommand)
  const composedRef = useComposedRefs(popupRef, ref, blockScrollRef, modalStackRef)
  const { initialFocus = () => initialFocusOutsideFooter(popupRef.current) } = props
  const { render, finalFocus } = useReturnFocus(popupRef, initialFocus, props.initialFocus === undefined)
  return (
    <DialogPortal>
      <DialogOverlay
        ref={overlayRef}
        data-command-dialog={isCommand ? ((props as { "data-variant"?: string })["data-variant"] ?? "") : undefined}
      />
      <DialogPopup
        ref={composedRef}
        tabIndex={showCloseButton ? -1 : undefined}
        data-slot="dialog-content"
        data-placement={placement}
        data-has-close={showCloseButton ? "" : undefined}
        data-has-body={hasBody ? "" : undefined}
        data-has-footer={hasFooter ? "" : undefined}
        render={render}
        className={cn(
          "pk-dialog-content fixed left-1/2 z-50 flex w-full flex-col -translate-x-1/2 outline-none",
          placement === "center" && "top-1/2 -translate-y-1/2",
          className
        )}
        {...props}
        initialFocus={initialFocus}
        finalFocus={props.finalFocus ?? finalFocus}
      >
        {children}
        {showCloseButton && <CornerClose as={DialogPrimitive.Close} recipe="pk-dialog-close" />}
      </DialogPopup>
    </DialogPortal>
  )
}

const DialogHeader = part("div", "pk-dialog-header", "flex flex-col")

/**
 * The part of a long dialog that scrolls: put everything between DialogHeader and DialogFooter in
 * it, and the header and the footer stay where they are while this scrolls between them, so the
 * actions are always whole. A hairline marks an edge that hides content, and while it overflows it is a
 * tab stop (a region named by the dialog's title, or by your `aria-label`), so the keyboard can
 * scroll it. A dialog that fits its viewport looks the same with or without it.
 */
function DialogBody(allProps: React.ComponentProps<"div">) {
  const { className, ref, ...props } = allProps
  const bodyRef = React.useRef<HTMLDivElement>(null)
  const composedRef = useComposedRefs(bodyRef, ref)
  useAncestorFlag(bodyRef, '[data-slot="dialog-content"]', "data-has-body")
  React.useLayoutEffect(() => {
    const parent = bodyRef.current?.parentElement
    if (parent?.tagName !== "FORM") return
    return incrementFlag(parent, "data-has-dialog-body")
  }, [])
  const [overflows, setOverflows] = React.useState(false)
  const [titleId, setTitleId] = React.useState<string>()
  React.useLayoutEffect(() => {
    const body = bodyRef.current
    if (!body) return
    return onContentSize(body, () => {
      // An overflow no deeper than the end padding (kept for a focus halo) hides no content.
      const hidden = body.scrollHeight - body.clientHeight
      const isCut = hidden > Math.max(1, parseFloat(getComputedStyle(body).paddingBottom) || 0)
      syncScrollFade(body, "y")
      setOverflows(isCut)
      if (isCut) setTitleId(body.closest('[role="dialog"], [role="alertdialog"]')?.getAttribute("aria-labelledby") ?? undefined)
    })
  }, [])
  const labelled = props["aria-label"] != null || props["aria-labelledby"] != null
  return (
    <div
      ref={composedRef}
      data-slot="dialog-body"
      data-overflowing={overflows ? "" : undefined}
      role={overflows ? "region" : undefined}
      tabIndex={overflows ? 0 : undefined}
      aria-labelledby={overflows && !labelled ? titleId : undefined}
      className={cn("pk-dialog-body", className)}
      {...props}
    />
  )
}

function DialogFooter(
  allProps: React.ComponentProps<"div"> & {
    showCloseButton?: boolean
  },
) {
  const { className, showCloseButton = false, children, ref, ...props } = allProps
  const t = useKitStrings()
  const footerRef = React.useRef<HTMLDivElement>(null)
  const composedRef = useComposedRefs(footerRef, ref)
  useAncestorFlag(footerRef, '[data-slot="dialog-content"]', "data-has-footer")
  useStackRow(footerRef)
  return (
    <div
      ref={composedRef}
      data-slot="dialog-footer"
      className={cn(
        "pk-dialog-footer flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:justify-end sm:data-stacked:flex-col-reverse sm:data-stacked:flex-nowrap sm:data-stacked:items-stretch sm:data-stacked:[&>*]:mx-0",
        className
      )}
      {...props}
    >
      {children}
      {showCloseButton && (
        <DialogPrimitive.Close render={<Button variant="outline" />}>
          {t.close}
        </DialogPrimitive.Close>
      )}
    </div>
  )
}

const DialogTitle: Of<DialogPrimitive.Title.Props> = part(DialogPrimitive.Title, "pk-dialog-title", "pk-font-heading")
const DialogDescription: Of<DialogPrimitive.Description.Props> = part(DialogPrimitive.Description, "pk-dialog-description")

export {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
}
