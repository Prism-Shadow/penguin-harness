"use client"

import { useComposedRefs } from "../lib/text"
import { cn } from "../lib/utils"
import * as ResizablePrimitive from "react-resizable-panels"

function ResizablePanelGroup({
  className,
  ...props
}: ResizablePrimitive.GroupProps) {
  return (
    <ResizablePrimitive.Group
      data-slot="resizable-panel-group"
      className={cn(
        "pk-resizable-panel-group flex h-full w-full aria-[orientation=vertical]:flex-col",
        className
      )}
      {...props}
    />
  )
}

function ResizablePanel({ ...props }: ResizablePrimitive.PanelProps) {
  return <ResizablePrimitive.Panel data-slot="resizable-panel" {...props} />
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
