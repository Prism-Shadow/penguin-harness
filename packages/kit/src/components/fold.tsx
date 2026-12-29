"use client"

import { Collapsible as CollapsiblePrimitive } from "@base-ui/react/collapsible"
import { ChevronRightIcon } from "lucide-react"
import { slotted, type Of } from "../lib/part"
import { showOpened } from "../lib/show-opened"
import { cn } from "../lib/utils"
import { buttonVariants } from "./button"

/**
 * A fold: a quiet "Licenses" or "Earlier releases" toggle whose chevron turns as the content under
 * it opens. It is a Collapsible with a ghost-button trigger, for secondary content with no title of
 * its own to hang a "?" on.
 */
const Fold: Of<CollapsiblePrimitive.Root.Props> = slotted(CollapsiblePrimitive.Root, "fold")

/**
 * The toggle: a chevron and its label, aligned with the text above it. Pressed at the lower edge of a
 * scroller, it brings what it opens into view.
 */
function FoldTrigger({
  className,
  size = "sm",
  onClick,
  children,
  ...props
}: CollapsiblePrimitive.Trigger.Props & {
  size?: "xs" | "sm" | "default"
}) {
  return (
    <CollapsiblePrimitive.Trigger
      data-slot="fold-trigger"
      className={cn(buttonVariants({ variant: "ghost", size }), "pk-fold-trigger group/fold-trigger text-start", className)}
      onClick={(event) => {
        onClick?.(event)
        showOpened(event.currentTarget)
      }}
      {...props}
    >
      <ChevronRightIcon aria-hidden="true" className="pk-fold-chevron" />
      {children}
    </CollapsiblePrimitive.Trigger>
  )
}

/** What the fold opens. Unmounted while folded; `keepMounted` keeps it in the DOM, hidden. */
function FoldContent({ className, ...props }: CollapsiblePrimitive.Panel.Props) {
  return (
    <CollapsiblePrimitive.Panel
      data-slot="fold-content"
      className={cn("pk-collapsible-content", className)}
      {...props}
    />
  )
}

export { Fold, FoldTrigger, FoldContent }
