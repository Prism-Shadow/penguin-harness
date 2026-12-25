"use client"

import * as React from "react"
import { hasNativeRO } from "../lib/env"
import { Tabs as TabsPrimitive } from "@base-ui/react/tabs"
import { cva, type VariantProps } from "class-variance-authority"
import { ChevronDownIcon } from "lucide-react"
import { panelFadeThrough, useLeavePlace, useSwapAnimation } from "../lib/presence"
import { useIndicator } from "../lib/indicator"
import { useScrollFade } from "../lib/scroll"
import { useComposedRefs } from "../lib/text"
import { cn } from "../lib/utils"
import { Button } from "./button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "./dropdown-menu"
import { useKitStrings } from "./kit-provider"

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
      // Without a value it opens the first tab, says so, and never follows a value again: another
      // root does once one is given.
      key={value === undefined ? "own" : "given"}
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
  "pk-tabs-list group/tabs-list",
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
 * Keeps the active tab in view in a list that scrolls sideways: at once on mount and while the
 * list is resized, and with a glide when the selection changes (a click on a half-hidden tab, an
 * arrow key, a route change). Only the list scrolls, never the page, and a tab already in view
 * stays where it is. Until someone moves the list, each new width of it or of a tab, and each tab
 * that arrives later, places it again: from its start as the page opened, so that where the tabs come
 * to rest does not depend on what arrived last; after a choice, which the page may make itself as it
 * loads, only as far as the chosen tab needs.
 */
function useRevealActiveTab(ref: React.RefObject<HTMLDivElement | null>) {
  React.useEffect(() => {
    const list = ref.current
    if (!list || typeof MutationObserver === "undefined") return
    /** Where this left the list: nowhere yet at first and after a choice; null once it was moved. */
    let placed: number | null | undefined
    /** Where a glide is taking it. */
    let goal: number | null = null
    let chosen = false
    const noteMove = () => {
      if (typeof placed !== "number") return
      // Narrower tabs may have pulled the list back; that is nobody's doing.
      const left = Math.min(Math.abs(placed), Math.max(0, list.scrollWidth - list.clientWidth))
      if (Math.abs(Math.abs(list.scrollLeft) - left) >= 1) placed = null
    }
    const reveal = (glide: boolean) => {
      if (list.scrollWidth <= list.clientWidth + 1) return
      const tab = list.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')
      if (!tab) return
      const box = list.getBoundingClientRect()
      const at = tab.getBoundingClientRect()
      const margin = Math.min(REVEAL_MARGIN, Math.max(0, (box.width - at.width) / 2))
      const start = chosen || placed === null ? 0 : list.scrollLeft
      const before = at.left - (box.left + margin) + start
      const after = at.right - (box.right - margin) + start
      const delta = (before < 0 ? before : after > 0 ? Math.min(after, before) : 0) - start
      const room = list.scrollWidth - list.clientWidth
      const rtl = getComputedStyle(list).direction === "rtl"
      const left = Math.min(rtl ? 0 : room, Math.max(rtl ? -room : 0, list.scrollLeft + delta))
      // It is on its way there.
      if (goal !== null && Math.abs(left - goal) < 1) return
      if (Math.abs(left - list.scrollLeft) >= 1) {
        const smooth = glide && !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
        list.scrollTo({ left, behavior: smooth ? "smooth" : "instant" })
        goal = null
        if (smooth) {
          // Where no event tells the glide's end, the list counts as moved.
          if ("onscrollend" in list) goal = left
          else placed = null
          return
        }
      } else if (goal !== null) return
      if (placed !== null) placed = list.scrollLeft
    }
    const settle = () => {
      if (goal === null) return
      const arrived = Math.abs(list.scrollLeft - goal) <= 1
      goal = null
      // A hand took it on the way.
      if (!arrived) placed = null
      else reveal(false)
    }
    list.addEventListener("scrollend", settle)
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
    // A native observer calls back once at the start and then on each resize, in the frame that
    // laid the list out.
    const sized = nativeRO
      ? new ResizeObserver((entries) => {
          noteMove()
          // The next frame's reveal measures by itself.
          if (raf) return
          // A tab's new width moves no list that someone has moved, and cuts no glide short.
          if (placed !== null || entries.some((entry) => entry.target === list)) reveal(goal !== null)
        })
      : null
    if (sized) for (const el of [list, ...list.children]) sized.observe(el)
    else reveal(false)
    const observer = new MutationObserver(() => {
      chosen = true
      placed = undefined
      goal = null
      scheduleReveal(true)
    })
    observer.observe(list, { attributes: true, attributeFilter: ["aria-selected"], subtree: true })
    // A tab that arrives later moves the others or gives the list more room to scroll: its first
    // size is told like any new width.
    const added = new MutationObserver((records) => {
      for (const { addedNodes } of records)
        for (const node of addedNodes) if (node instanceof Element) sized?.observe(node)
    })
    if (sized) added.observe(list, { childList: true })
    return () => {
      if (raf) cancelAnimationFrame(raf)
      list.removeEventListener("scrollend", settle)
      sized?.disconnect()
      observer.disconnect()
      added.disconnect()
    }
  }, [ref])
}

/** What each tab shows, by its element: the menu of tabs shows the same. */
const TabLabelsContext = React.createContext<WeakMap<Element, React.ReactNode> | null>(null)

/**
 * The menu at the end of a list that is too narrow for its tabs: every tab, the open one checked,
 * so its content does not depend on how far the list is scrolled. Choosing an entry presses the
 * tab itself, and the list brings it into view. The button is there only while a tab is out of
 * sight; the tabs are measured against the row and not the list, which the button narrows, so it
 * cannot flicker at the width where they just fit. A row that gets wide enough keeps the button
 * until its menu, which hangs on it, is closed, and hands the button's focus to the open tab. The
 * button fades as it comes and goes.
 */
function TabsMenu({
  listRef,
  labels,
}: {
  listRef: React.RefObject<HTMLDivElement | null>
  labels: WeakMap<Element, React.ReactNode>
}) {
  const t = useKitStrings()
  const button = React.useRef<HTMLButtonElement>(null)
  const [tabs, setTabs] = React.useState<HTMLElement[]>([])
  const open = React.useRef(false)
  const sync = React.useCallback(() => {
    const list = listRef.current
    const row = list?.parentElement
    const el = button.current
    if (!list || !row || !el || open.current) return
    const fits = list.scrollWidth <= row.clientWidth + 1
    if (fits && el === document.activeElement) {
      list.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus({ preventScroll: true })
    }
    el.hidden = fits
  }, [listRef])
  React.useLayoutEffect(() => {
    const list = listRef.current
    const row = list?.parentElement
    if (!list || !row) return
    if (!hasNativeRO()) sync()
    if (typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(sync)
    const watch = () => {
      for (const el of [row, ...list.children]) observer.observe(el)
    }
    watch()
    const added = new MutationObserver(watch)
    added.observe(list, { childList: true })
    return () => {
      observer.disconnect()
      added.disconnect()
    }
  }, [listRef, sync])
  return (
    <DropdownMenu
      onOpenChange={(next) => {
        if (next) setTabs([...(listRef.current?.querySelectorAll<HTMLElement>('[role="tab"]') ?? [])])
        open.current = next
      }}
      // The menu has given its focus back to the button by the next frame.
      onOpenChangeComplete={(next) => {
        if (!next) requestAnimationFrame(sync)
      }}
    >
      <DropdownMenuTrigger
        render={
          <Button
            ref={button}
            hidden
            variant="ghost"
            size="icon-sm"
            data-slot="tabs-menu"
            className="motion-fit [&[hidden]]:opacity-0"
            aria-label={t.allTabs}
            title={t.allTabs}
          />
        }
      >
        <ChevronDownIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuRadioGroup value={tabs.findIndex((tab) => tab.ariaSelected === "true")}>
          {tabs.map((tab, index) => (
            <DropdownMenuRadioItem
              key={index}
              value={index}
              closeOnClick
              disabled={tab.ariaDisabled === "true"}
              onClick={() => tab.click()}
            >
              {labels.get(tab)}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * The tabs of a horizontal list keep their width; a list too narrow for them scrolls sideways and
 * fades at the edge. `overflow="menu"` adds a button after the list that opens a menu of all its
 * tabs, for a list that may run out of room where people use it: a fade alone is easy to miss, and
 * a mouse without a sideways wheel cannot scroll it. `ruled` spans its place and draws the rule under
 * all tabs, for line tabs at the top of a panel.
 */
function TabsList({
  className,
  variant = "default",
  overflow = "scroll",
  ruled,
  children,
  ref,
  ...props
}: TabsPrimitive.List.Props &
  VariantProps<typeof tabsListVariants> & {
    overflow?: "scroll" | "menu"
    ruled?: boolean
  }) {
  const listRef = React.useRef<HTMLDivElement | null>(null)
  const fadeRef = useScrollFade<HTMLDivElement>("x")
  const pill = React.useRef<HTMLSpanElement>(null)
  const [labels] = React.useState(() => new WeakMap<Element, React.ReactNode>())
  const menu = overflow === "menu"
  useRevealActiveTab(listRef)
  useIndicator(listRef, pill, "[aria-selected=true]")
  const list = (
    <TabsPrimitive.List
      ref={useComposedRefs(ref, listRef, fadeRef)}
      data-slot="tabs-list"
      data-variant={variant}
      className={cn(tabsListVariants({ variant }), ruled && "w-full justify-start border-b", menu && "min-w-0 shrink scroll-px-8", className)}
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
  if (!menu) return list
  return (
    <TabLabelsContext.Provider value={labels}>
      <div data-slot="tabs-row" className="flex w-full min-w-0 shrink-0 items-center gap-1">
        {list}
        <TabsMenu listRef={listRef} labels={labels} />
      </div>
    </TabLabelsContext.Provider>
  )
}

function TabsTrigger(p: TabsPrimitive.Tab.Props) {
  const { className, ref, ...props } = p
  const labels = React.useContext(TabLabelsContext)
  const tab = React.useRef<HTMLElement>(null)
  React.useLayoutEffect(() => {
    if (tab.current) labels?.set(tab.current, props.children)
  })
  return (
    <TabsPrimitive.Tab
      ref={useComposedRefs(ref, tab)}
      data-slot="tabs-trigger"
      className={cn("pk-tabs-trigger", className)}
      {...props}
    />
  )
}

/*
 * Switching tabs fades through: the old panel, held by Base UI until its fade ends, is lifted out
 * of the flow at the place it last had (so the two never stack) and is gone within a few
 * frames (effects.through) while the new one fades in where it was, from the same frame.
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
