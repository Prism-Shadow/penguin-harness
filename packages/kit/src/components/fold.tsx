"use client"

import { Collapsible as CollapsiblePrimitive } from "@base-ui/react/collapsible"
import { ChevronRightIcon } from "lucide-react"
import { holdBelowPanel } from "../lib/below"
import { cn } from "../lib/utils"
import { buttonVariants } from "./button"

/**
 * A fold: a quiet "Licenses" or "Earlier releases" toggle whose chevron turns as the content under
 * it opens. It is a Collapsible with a ghost-button trigger, for secondary content with no title of
 * its own to hang a "?" on.
 */
function Fold({ ...props }: CollapsiblePrimitive.Root.Props) {
  return <CollapsiblePrimitive.Root data-slot="fold" {...props} />
}

/**
 * The toggle: a chevron and its label, aligned with the text above it (the ghost button's start
 * padding is pulled back). It carries `aria-expanded` and `aria-controls`.
 */
function FoldTrigger({
  className,
  size = "sm",
  children,
  ...props
}: CollapsiblePrimitive.Trigger.Props & {
  size?: "xs" | "sm" | "default"
}) {
  return (
    <CollapsiblePrimitive.Trigger
      data-slot="fold-trigger"
      className={cn(buttonVariants({ variant: "ghost", size }), "pk-fold-trigger group/fold-trigger", className)}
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
      onTransitionRun={holdBelowPanel}
      {...props}
    />
  )
}

export { Fold, FoldTrigger, FoldContent }
