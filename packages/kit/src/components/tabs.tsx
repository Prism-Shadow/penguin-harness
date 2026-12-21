"use client"

import * as React from "react"
import { hasNativeRO } from "../lib/env"
import { Tabs as TabsPrimitive } from "@base-ui/react/tabs"
import { cva, type VariantProps } from "class-variance-authority"
import { panelFadeThrough, useLeavePlace, useSwapAnimation } from "../lib/presence"
import { useIndicator } from "../lib/indicator"
import { useScrollFade } from "../lib/scroll"
import { useComposedRefs } from "../lib/text"
import { cn } from "../lib/utils"

/**
 * When another tab is chosen, the box glides to the new panel's height on spatial.default instead
 * of jumping (a dialog or popover around it follows), while the panels fade through.
 */
function Tabs({
  className,
  orientation = "horizontal",
  value,
  defaultValue,
  onValueChange,
  ref,
  ...props
}: TabsPrimitive.Root.Props) {
  const root = React.useRef<HTMLDivElement>(null)
  const [own, setOwn] = React.useState(defaultValue)
  useSwapAnimation(root, value === undefined ? own : value, { height: true, fade: false })
  return (
    <TabsPrimitive.Root
      ref={useComposedRefs(ref, root)}
      value={value}
      defaultValue={defaultValue}
      onValueChange={(next, details) => {
        setOwn(next)
        onValueChange?.(next, details)
      }}
      data-slot="tabs"
      data-orientation={orientation}
      className={cn(
        "pk-tabs group/tabs relative flex data-horizontal:flex-col",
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
    let raf = 0
    const nativeRO = hasNativeRO()
    const scheduleReveal = (glide: boolean) => {
      if (!nativeRO) {
        reveal(glide)
        return
      }
      if (raf) cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => {
        raf = 0
        if (list.isConnected) reveal(glide)
      })
    }
    scheduleReveal(false)
    const observer = new MutationObserver(() => scheduleReveal(true))
    observer.observe(list, { attributes: true, attributeFilter: ["aria-selected"], subtree: true })
    return () => {
      if (raf) cancelAnimationFrame(raf)
      observer.disconnect()
    }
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
  const fadeRef = useScrollFade<HTMLDivElement>("x")
  const pill = React.useRef<HTMLSpanElement>(null)
  useRevealActiveTab(listRef)
  useIndicator(listRef, pill, "[aria-selected=true]")
  return (
    <TabsPrimitive.List
      ref={useComposedRefs(ref, listRef, fadeRef)}
      data-slot="tabs-list"
      data-variant={variant}
      className={cn(tabsListVariants({ variant }), className)}
      {...props}
    >
      {/* The chosen tab is marked by one indicator that slides to it, so the selection visibly
          moves instead of two fills crossfading: the line variant's underline (Base UI places
          it), the default variant's pill (lib/indicator.ts). */}
      {variant !== "line" && <span ref={pill} aria-hidden data-slot="tabs-pill" className="pk-tabs-pill" />}
      {children}
      {variant === "line" && <TabsPrimitive.Indicator data-slot="tabs-indicator" className="pk-tabs-indicator" />}
    </TabsPrimitive.List>
  )
}

function TabsTrigger(p: TabsPrimitive.Tab.Props) {
  const { className, ...props } = p
  return (
    <TabsPrimitive.Tab
      data-slot="tabs-trigger"
      className={cn(
        "pk-tabs-trigger relative inline-flex h-[calc(100%-1px)] items-center justify-center whitespace-nowrap text-muted-foreground group-data-vertical/tabs:w-full group-data-vertical/tabs:justify-start hover:text-foreground outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0",
        "data-active:text-foreground",
        className
      )}
      {...props}
    />
  )
}

/*
 * Switching tabs fades through: the old panel, held by Base UI until its fade ends, is lifted out
 * of the flow at the place it last had (so the two never stack) and fades out on effects.fast; the
 * new one fades in on effects.default where it was, once the old one has nearly gone.
 */
function TabsContent(p: TabsPrimitive.Panel.Props) {
  const { className, style, ref, ...props } = p
  const panelRef = React.useRef<HTMLDivElement>(null)
  const placeStyle = useLeavePlace(panelRef, style)
  const composedRef = useComposedRefs(ref, panelRef)
  return (
    <TabsPrimitive.Panel
      ref={composedRef}
      data-slot="tabs-content"
      className={cn("pk-tabs-content flex-1 outline-none", panelFadeThrough, className)}
      style={placeStyle}
      {...props}
    />
  )
}

export { Tabs, TabsList, TabsTrigger, TabsContent, tabsListVariants }
