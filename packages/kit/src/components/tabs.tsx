"use client"

import * as React from "react"
import { Tabs as TabsPrimitive } from "@base-ui/react/tabs"
import { cva, type VariantProps } from "class-variance-authority"
import { useComposedRefs } from "../lib/text"
import { cn } from "../lib/utils"

function Tabs({
  className,
  orientation = "horizontal",
  ...props
}: TabsPrimitive.Root.Props) {
  return (
    <TabsPrimitive.Root
      data-slot="tabs"
      data-orientation={orientation}
      className={cn(
        "pk-tabs group/tabs flex data-horizontal:flex-col",
        className
      )}
      {...props}
    />
  )
}

const tabsListVariants = cva(
  "pk-tabs-list group/tabs-list relative inline-flex w-fit items-center justify-center text-muted-foreground group-data-horizontal/tabs:max-w-full group-data-horizontal/tabs:justify-start group-data-horizontal/tabs:overflow-x-auto group-data-horizontal/tabs:overflow-y-hidden group-data-horizontal/tabs:scroll-fade-x group-data-vertical/tabs:h-fit group-data-vertical/tabs:flex-col",
  {
    variants: {
      variant: {
        default: "pk-tabs-list-variant-default bg-muted",
        line: "pk-tabs-list-variant-line gap-1 bg-transparent",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

/** Room kept between the revealed tab and the list's edge, so the edge fade does not cover it. */
const REVEAL_MARGIN = 32

/**
 * Keeps the active tab in view in a list that scrolls sideways: at once on mount, and with a
 * glide when the selection changes (a click on a half-hidden tab, an arrow key, a route change).
 * Only the list scrolls, never the page, and a tab already in view stays where it is.
 */
function useRevealActiveTab(ref: React.RefObject<HTMLDivElement | null>) {
  React.useEffect(() => {
    const list = ref.current
    if (!list || typeof MutationObserver === "undefined") return
    const reveal = (glide: boolean) => {
      if (list.scrollWidth <= list.clientWidth + 1) return
      const tab = list.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')
      if (!tab) return
      const box = list.getBoundingClientRect()
      const at = tab.getBoundingClientRect()
      const margin = Math.min(REVEAL_MARGIN, Math.max(0, (box.width - at.width) / 2))
      const before = at.left - (box.left + margin)
      const after = at.right - (box.right - margin)
      const delta = before < 0 ? before : after > 0 ? Math.min(after, before) : 0
      if (Math.abs(delta) < 1) return
      const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
      list.scrollTo({ left: list.scrollLeft + delta, behavior: glide && !reduced ? "smooth" : "instant" })
    }
    reveal(false)
    const observer = new MutationObserver(() => reveal(true))
    observer.observe(list, { attributes: true, attributeFilter: ["aria-selected"], subtree: true })
    return () => observer.disconnect()
  }, [ref])
}

function TabsList({
  className,
  variant = "default",
  children,
  ref,
  ...props
}: TabsPrimitive.List.Props & VariantProps<typeof tabsListVariants>) {
  const listRef = React.useRef<HTMLDivElement | null>(null)
  useRevealActiveTab(listRef)
  return (
    <TabsPrimitive.List
      ref={useComposedRefs(ref, listRef)}
      data-slot="tabs-list"
      data-variant={variant}
      className={cn(tabsListVariants({ variant }), className)}
      {...props}
    >
      {children}
      {/* The line variant's underline is one indicator that slides to the active tab, so the
          selection visibly moves instead of two underlines crossfading. */}
      {variant === "line" && (
        <TabsPrimitive.Indicator
          data-slot="tabs-indicator"
          className="pk-tabs-indicator"
        />
      )}
    </TabsPrimitive.List>
  )
}

function TabsTrigger({ className, ...props }: TabsPrimitive.Tab.Props) {
  return (
    <TabsPrimitive.Tab
      data-slot="tabs-trigger"
      className={cn(
        "pk-tabs-trigger relative inline-flex h-[calc(100%-1px)] flex-1 items-center justify-center whitespace-nowrap text-muted-foreground transition-[color,background-color,border-color,box-shadow] group-data-vertical/tabs:w-full group-data-vertical/tabs:justify-start hover:text-foreground outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0",
        "group-data-[variant=line]/tabs-list:bg-transparent group-data-[variant=line]/tabs-list:data-active:bg-transparent dark:group-data-[variant=line]/tabs-list:data-active:border-transparent dark:group-data-[variant=line]/tabs-list:data-active:bg-transparent",
        "data-active:bg-background data-active:text-foreground dark:data-active:border-input dark:data-active:bg-input-fill/30",
        className
      )}
      {...props}
    />
  )
}

function TabsContent({ className, ...props }: TabsPrimitive.Panel.Props) {
  return (
    <TabsPrimitive.Panel
      data-slot="tabs-content"
      className={cn("pk-tabs-content flex-1 outline-none", className)}
      {...props}
    />
  )
}

export { Tabs, TabsList, TabsTrigger, TabsContent, tabsListVariants }
