"use client"

import { useComposedRefs } from "../lib/text"
import { cn } from "../lib/utils"
import * as ResizablePrimitive from "react-resizable-panels"

type PanelSizing = "share" | "whole" | "none" | "own"

// Over the shares that the library writes inline, which stay as they are for when a panel takes them
// up again. Beside a panel with its own width the others have the rest.
const SIZING =
  "[&>[data-sizing=whole]]:grow! [&>[data-sizing=none]]:grow-0! [&>[data-sizing=none]]:overflow-hidden! [&>[data-sizing=none]]:[content-visibility:hidden] [&>[data-sizing=own]]:grow-0! [&>[data-sizing=own]]:shrink-0! [&>[data-sizing=own]]:basis-auto! [&>[data-sizing=own]~[data-panel]]:grow!"

function ResizablePanelGroup({
  className,
  ...props
}: ResizablePrimitive.GroupProps) {
  return (
    <ResizablePrimitive.Group
      data-slot="resizable-panel-group"
      className={cn(
        "pk-resizable-panel-group flex h-full w-full aria-[orientation=vertical]:flex-col",
        SIZING,
        className
      )}
      {...props}
    />
  )
}

/**
 * One panel. `sizing` sets its share of the group aside while keeping it: `whole` and `none` for a
 * narrow window that shows one panel at a time, `own` for a panel as wide as its own `width`. As
 * the attribute `data-sizing` it can also be set by hand, without a render.
 */
function ResizablePanel({ sizing, ...props }: ResizablePrimitive.PanelProps & { sizing?: PanelSizing }) {
  return <ResizablePrimitive.Panel data-slot="resizable-panel" data-sizing={sizing} {...props} />
}

// A press with the mouse is no visit: the library focuses the divider for it, unlit, and blurs it
// after the drag, and whoever was writing has the keyboard nowhere. Both calls are passed over.
function keepFocus(handle: HTMLDivElement | null) {
  if (!handle) return
  handle.focus = (options?: FocusOptions & { focusVisible?: boolean }) => {
    if (options?.focusVisible !== false) HTMLElement.prototype.focus.call(handle, options)
  }
  handle.blur = () => {
    if (handle.dataset.separator !== "active") HTMLElement.prototype.blur.call(handle)
  }
}

function ResizableHandle({
  withHandle,
  className,
  elementRef,
  ...props
}: ResizablePrimitive.SeparatorProps & {
  withHandle?: boolean
}) {
  return (
    <ResizablePrimitive.Separator
      data-slot="resizable-handle"
      elementRef={useComposedRefs(keepFocus, elementRef)}
      className={cn(
        "pk-resizable-handle relative flex w-px items-center justify-center bg-border ring-offset-background after:absolute after:inset-y-0 after:left-1/2 after:w-1 after:-translate-x-1/2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden aria-[orientation=horizontal]:h-px aria-[orientation=horizontal]:w-full aria-[orientation=horizontal]:after:left-0 aria-[orientation=horizontal]:after:h-1 aria-[orientation=horizontal]:after:w-full aria-[orientation=horizontal]:after:translate-x-0 aria-[orientation=horizontal]:after:-translate-y-1/2 [&[aria-orientation=horizontal]>div]:rotate-90",
        className
      )}
      {...props}
    >
      {withHandle && (
        <div className="pk-resizable-handle-icon z-10 flex shrink-0" />
      )}
    </ResizablePrimitive.Separator>
  )
}

export { ResizableHandle, ResizablePanel, ResizablePanelGroup }
