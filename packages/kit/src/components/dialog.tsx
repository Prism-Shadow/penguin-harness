"use client"

import { XIcon } from "lucide-react"
import * as React from "react"
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog"
import { initialFocusOutsideFooter } from "../lib/focus"
import { useComposedRefs } from "../lib/text"
import { cn } from "../lib/utils"
import { useKitStrings } from "./kit-provider"

import { Button } from "./button"

function Dialog({ ...props }: DialogPrimitive.Root.Props) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />
}

function DialogTrigger({ ...props }: DialogPrimitive.Trigger.Props) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />
}

function DialogPortal({ ...props }: DialogPrimitive.Portal.Props) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />
}

function DialogClose({ ...props }: DialogPrimitive.Close.Props) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />
}

function DialogOverlay({
  className,
  ...props
}: DialogPrimitive.Backdrop.Props) {
  return (
    <DialogPrimitive.Backdrop
      data-slot="dialog-overlay"
      className={cn("pk-dialog-overlay fixed inset-0 isolate z-50", className)}
      {...props}
    />
  )
}

/**
 * Marks a dialog whose content itself scrolls (it has no DialogBody and is taller than its cap)
 * with `data-scrolling`, so its header, footer and close button stay on screen while the rest
 * scrolls between them.
 */
function useBlockScroll(popup: HTMLDivElement | null) {
  React.useEffect(() => {
    if (!popup || typeof ResizeObserver === "undefined") return
    const measure = () => {
      const overflowY = getComputedStyle(popup).overflowY
      const scrolls =
        (overflowY === "auto" || overflowY === "scroll") && popup.scrollHeight > popup.clientHeight + 1
      if (scrolls) popup.setAttribute("data-scrolling", "")
      else popup.removeAttribute("data-scrolling")
    }
    const resize = new ResizeObserver(measure)
    const watch = () => {
      resize.observe(popup)
      for (const child of Array.from(popup.children)) {
        resize.observe(child)
        // A form between the content and its parts: its children change the height too.
        if (child.tagName === "FORM") for (const part of Array.from(child.children)) resize.observe(part)
      }
    }
    watch()
    measure()
    const mutation = new MutationObserver(() => {
      watch()
      measure()
    })
    mutation.observe(popup, { childList: true, subtree: true })
    return () => {
      resize.disconnect()
      mutation.disconnect()
      popup.removeAttribute("data-scrolling")
    }
  }, [popup])
}

function DialogContent({
  className,
  children,
  showCloseButton = true,
  placement = "center",
  ref,
  ...props
}: DialogPrimitive.Popup.Props & {
  showCloseButton?: boolean
  /**
   * `"center"` (the default) centres the dialog in the viewport. `"top"` pins its top edge
   * (12% of the viewport down, at least 1rem) so only the bottom edge moves when its height
   * changes: use it for a dialog with tabs or a segmented control whose panels differ in height,
   * so the tab strip stays under the pointer.
   */
  placement?: "center" | "top"
}) {
  const t = useKitStrings()
  const popupRef = React.useRef<HTMLDivElement>(null)
  const [popup, setPopup] = React.useState<HTMLDivElement | null>(null)
  const composedRef = useComposedRefs(popupRef, ref, setPopup)
  useBlockScroll(popup)
  return (
    <DialogPortal>
      <DialogOverlay />
      <DialogPrimitive.Popup
        ref={composedRef}
        data-slot="dialog-content"
        data-placement={placement}
        initialFocus={() => initialFocusOutsideFooter(popupRef.current)}
        className={cn(
          "pk-dialog-content fixed left-1/2 z-50 flex w-full flex-col -translate-x-1/2 outline-none",
          placement === "center" && "top-1/2 -translate-y-1/2",
          className
        )}
        {...props}
      >
        {children}
        {showCloseButton && (
          <DialogPrimitive.Close
            data-slot="dialog-close"
            render={
              <Button
                variant="ghost"
                className="pk-dialog-close"
                size="icon-sm"
              />
            }
          >
            <XIcon />
            <span className="sr-only">{t.close}</span>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Popup>
    </DialogPortal>
  )
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn("pk-dialog-header flex flex-col", className)}
      {...props}
    />
  )
}

/**
 * The part of a long dialog that scrolls: put everything between DialogHeader and DialogFooter in
 * it, and the header and the footer stay where they are while this scrolls between them, so the
 * actions are always whole. It fades the edge it can scroll toward, and while it overflows it is a
 * tab stop (a region named by the dialog's title, or by your `aria-label`), so the keyboard can
 * scroll it. A dialog that fits its viewport looks the same with or without it.
 */
function DialogBody({ className, ref, ...props }: React.ComponentProps<"div">) {
  const bodyRef = React.useRef<HTMLDivElement>(null)
  const composedRef = useComposedRefs(bodyRef, ref)
  const [overflows, setOverflows] = React.useState(false)
  const [titleId, setTitleId] = React.useState<string>()
  React.useLayoutEffect(() => {
    const body = bodyRef.current
    if (!body) return
    const measure = () => {
      setOverflows(body.scrollHeight > body.clientHeight + 1)
      setTitleId(
        body.closest('[role="dialog"], [role="alertdialog"]')?.getAttribute("aria-labelledby") ?? undefined
      )
    }
    measure()
    if (typeof ResizeObserver === "undefined") return
    const resize = new ResizeObserver(measure)
    resize.observe(body)
    for (const child of Array.from(body.children)) resize.observe(child)
    const mutation = new MutationObserver(() => {
      for (const child of Array.from(body.children)) resize.observe(child)
      measure()
    })
    mutation.observe(body, { childList: true, subtree: true, characterData: true })
    return () => {
      resize.disconnect()
      mutation.disconnect()
    }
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

function DialogFooter({
  className,
  showCloseButton = false,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  showCloseButton?: boolean
}) {
  const t = useKitStrings()
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        "pk-dialog-footer flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:justify-end",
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

function DialogTitle({ className, ...props }: DialogPrimitive.Title.Props) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn("pk-dialog-title pk-font-heading", className)}
      {...props}
    />
  )
}

function DialogDescription({
  className,
  ...props
}: DialogPrimitive.Description.Props) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn("pk-dialog-description", className)}
      {...props}
    />
  )
}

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
