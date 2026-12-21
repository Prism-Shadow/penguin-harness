"use client"

import { XIcon } from "lucide-react"
import * as React from "react"
import { hasNativeRO } from "../lib/env"
import { Tabs as TabsPrimitive } from "@base-ui/react/tabs"
import { useAncestorFlag } from "../lib/dom-flag"
import { useIndicator } from "../lib/indicator"
import { holdClip, panelFadeThrough, timingOf, useLeavePlace } from "../lib/presence"
import { useScrollFade } from "../lib/scroll"
import { textOf, useComposedRefs } from "../lib/text"
import { cn } from "../lib/utils"
import { Button } from "./button"
import { useKitStrings } from "./kit-provider"

/**
 * A panel docked to an edge of the page: a band along the bottom of the main column, or a column
 * at the end of the window. It holds tabs (a terminal, a file, a browser page), each with its own
 * close button, a cluster of actions in its header, and the shown tab's body.
 *
 * Closed, the dock stays mounted at size 0 and inert, so a terminal's scrollback or an editor's
 * draft survives a close. Its tab panels stay mounted too. While it opens and closes, the inside is
 * laid out at the dock's full size and uncovered, so nothing in it reflows mid-motion. The reader
 * sizes it with a `DockResizeHandle`; the size lives in `--dock-size` on the root.
 *
 * In a window narrower than 38rem a right dock lies over the main column instead of beside it, the
 * way the sidebar becomes a sheet on a phone: beside it, the main column would have no room. It
 * lies in its parent, never over the page: the kit makes the dock's parent its containing block
 * (`position: relative`, at zero specificity, so a parent's own positioning wins) and caps the dock
 * at the parent's width. In an `AppShell` that box is `AppShellBody`.
 *
 * Inside, everything keeps one gutter, `--dock-gutter` (`--spacing(3)`): a `DockSubBar` pads to
 * it, and a panel's body pads to it too (`px-(--dock-gutter)`), so switching tabs moves no text
 * sideways. An icon button at either end of a bar pulls out by its own inset, so its glyph, not
 * its box, sits on the gutter.
 *
 * Bar actions, in the header and in every sub-bar, are one size: ghost `icon-sm` buttons (a 16px
 * glyph at the stock spacing unit). `DockClose` defaults to it.
 */
type DockSide = "bottom" | "right"

const DockContext = React.createContext<{
  side: DockSide
  open: boolean
  setOpen: (open: boolean) => void
} | null>(null)

function useDock() {
  const context = React.useContext(DockContext)
  if (!context) throw new Error("Dock parts must be used within a Dock.")
  return context
}

function Dock({
  className,
  side = "bottom",
  open: openProp,
  defaultOpen = true,
  onOpenChange,
  children,
  ref,
  ...props
}: Omit<TabsPrimitive.Root.Props, "orientation"> & {
  /** The edge it is docked to. */
  side?: DockSide
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
}) {
  const [openState, setOpenState] = React.useState(defaultOpen)
  const open = openProp ?? openState
  const setOpen = React.useCallback(
    (next: boolean) => {
      setOpenState(next)
      onOpenChange?.(next)
    },
    [onOpenChange]
  )
  const dockRef = React.useRef<HTMLDivElement>(null)
  const composedRef = useComposedRefs(dockRef, ref)
  useAncestorFlag(dockRef, "parent", "data-dock-host", side === "right")
  const context = React.useMemo(() => ({ side, open, setOpen }), [side, open, setOpen])
  return (
    <DockContext.Provider value={context}>
      <TabsPrimitive.Root
        ref={composedRef}
        data-slot="dock"
        data-side={side}
        data-state={open ? "open" : "closed"}
        inert={!open}
        aria-hidden={open ? undefined : true}
        className={cn(
          "pk-dock relative flex shrink-0 flex-col overflow-hidden data-[side=bottom]:h-(--dock-size) data-[side=bottom]:w-full data-[side=right]:h-full data-[side=right]:w-(--dock-size) data-[state=closed]:data-[side=bottom]:h-0 data-[state=closed]:data-[side=right]:w-0 max-[38rem]:data-[side=right]:absolute max-[38rem]:data-[side=right]:inset-y-0 max-[38rem]:data-[side=right]:end-0 max-[38rem]:data-[side=right]:z-20 max-[38rem]:data-[side=right]:max-w-full",
          className
        )}
        {...props}
      >
        {/* Laid out at the open size whatever the box's size, anchored to the edge the dock
            opens from, so its content is uncovered rather than reflowed. */}
        <div
          data-slot="dock-inner"
          className="pk-dock-inner relative flex min-h-0 shrink-0 flex-col in-data-[side=bottom]:h-(--dock-size) in-data-[side=bottom]:w-full in-data-[side=right]:h-full in-data-[side=right]:w-(--dock-size)"
        >
          {children}
        </div>
      </TabsPrimitive.Root>
    </DockContext.Provider>
  )
}

/** The dock's top row: its tabs, then its actions. */
function DockHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dock-header"
      className={cn("pk-dock-header flex shrink-0 items-center", className)}
      {...props}
    />
  )
}

/** Scrolls `list` sideways, and nothing else, until `tab` is inside it with a little room to spare. */
function revealTab(list: HTMLElement, tab: HTMLElement, smooth: boolean) {
  const box = list.getBoundingClientRect()
  const item = tab.getBoundingClientRect()
  // Room for the edge fade, so the shown tab is never under it.
  const pad = Math.min(32, box.width / 6)
  let delta = 0
  if (item.left < box.left + pad) delta = item.left - box.left - pad
  else if (item.right > box.right - pad) delta = item.right - box.right + pad
  if (Math.abs(delta) < 1) return
  const reduced = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
  if (typeof list.scrollBy === "function") list.scrollBy({ left: delta, behavior: smooth && !reduced ? "smooth" : "auto" })
  else list.scrollLeft += delta
}

/**
 * The tabs, on one row: they scroll sideways once they outgrow the header, and fade at the edge
 * they can scroll toward. The shown tab is always scrolled into view: on mount, when another tab
 * is selected or added, and when the dock is resized.
 */
function DockTabList({ className, ref, children, ...props }: TabsPrimitive.List.Props) {
  const local = React.useRef<HTMLDivElement | null>(null)
  const fill = React.useRef<HTMLSpanElement>(null)
  useIndicator(local, fill, "[aria-selected=true]")
  const fadeRef = useScrollFade<HTMLDivElement>("x")
  const composedRef = useComposedRefs(ref, local, fadeRef)
  React.useEffect(() => {
    const list = local.current
    if (!list || typeof MutationObserver === "undefined") return
    let frame = 0
    let first = true
    const reveal = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const active = list.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')
        const tab = active?.closest<HTMLElement>('[data-slot="dock-tab"]') ?? active
        if (tab) revealTab(list, tab, !first)
        first = false
      })
    }
    reveal()
    const mutations = new MutationObserver(reveal)
    mutations.observe(list, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-selected"] })
    const resize = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(reveal)
    resize?.observe(list)
    return () => {
      cancelAnimationFrame(frame)
      mutations.disconnect()
      resize?.disconnect()
    }
  }, [])
  return (
    <TabsPrimitive.List
      ref={composedRef}
      data-slot="dock-tab-list"
      className={cn(
        "pk-dock-tab-list no-scrollbar flex min-w-0 flex-1 items-center overflow-x-auto scroll-fade-x",
        className
      )}
      {...props}
    >
      {/* The active tab's fill: one indicator that slides along the row to it. */}
      <span ref={fill} aria-hidden data-slot="dock-tab-indicator" className="pk-dock-tab-indicator" />
      {children}
    </TabsPrimitive.List>
  )
}

/**
 * One tab: its icon and name, and, with `onClose`, a close button beside it. The close button is a
 * sibling of the tab, not inside it (a button in a button is invalid). It is for the pointer: a
 * tab list may only hold tabs, so it is hidden from assistive technology and skipped by Tab. The
 * keyboard closes the focused tab with Delete (announced as the tab's shortcut); a middle click
 * closes it too. After a close, focus moves to the neighbouring tab instead of being lost.
 */
function DockTab({
  className,
  children,
  value,
  onClose,
  closeLabel,
  ...props
}: TabsPrimitive.Tab.Props & {
  /** Shows the close button, and is what it, Delete and a middle click call. */
  onClose?: () => void
  /** The close button's tooltip; "Close <the tab's text>" by default. */
  closeLabel?: string
}) {
  const t = useKitStrings()
  // The tab's name: its text, beside any icon.
  const text =
    textOf(children) ??
    (React.Children.toArray(children)
      .filter((c) => typeof c === "string" || typeof c === "number")
      .join("")
      .trim() || undefined)
  const self = React.useRef<HTMLDivElement>(null)
  const label = closeLabel ?? (text ? t.closeItem.replace("{label}", () => text) : t.closeTab)

  const closing = React.useRef(false)
  /**
   * Closes the tab, then focuses the tab after it (or before it, for the last one). From the
   * pointer the tab first fades out on effects.fast while its width closes on spatial.fast, so
   * its neighbours slide in instead of jumping; Delete closes it at once (no motion on frequent
   * keyboard actions).
   */
  const close = (animate = false) => {
    if (!onClose || closing.current) return
    const el = self.current
    if (animate && el && typeof el.animate === "function") {
      const reduce = el.ownerDocument.defaultView?.matchMedia("(prefers-reduced-motion: reduce)").matches
      const fade = timingOf(el, "effects-fast")
      const size = timingOf(el, "spatial-fast")
      const out: Animation[] = []
      let release: (() => void) | undefined
      if (fade.duration) out.push(el.animate({ opacity: [1, 0] }, { ...fade, fill: "forwards" }))
      if (!reduce && size.duration) {
        release = holdClip(el)
        // The list's gap closes with it, so the neighbours land where they stay.
        const gap = parseFloat(getComputedStyle(el.parentElement ?? el).columnGap) || 0
        out.push(el.animate({ width: [`${el.offsetWidth}px`, "0px"], minWidth: ["0px", "0px"], marginInlineEnd: ["0px", `${-gap}px`] }, { ...size, fill: "forwards" }))
      }
      if (out.length) {
        closing.current = true
        void Promise.all(out.map((a) => a.finished)).then(() => {
          closing.current = false
          closeNow()
          // Kept by its owner (a close it refused): it comes back.
          requestAnimationFrame(() => {
            if (!el.isConnected) return
            for (const a of out) a.cancel()
            release?.()
          })
        }, () => {
          closing.current = false
          release?.()
        })
        return
      }
    }
    closeNow()
  }
  const closeNow = () => {
    if (!onClose) return
    const tabs = Array.from(
      self.current?.closest("[role=tablist]")?.querySelectorAll<HTMLElement>("[role=tab]") ?? []
    )
    const mine = self.current?.querySelector<HTMLElement>("[role=tab]")
    const index = mine ? tabs.indexOf(mine) : -1
    const neighbour = index >= 0 ? (tabs[index + 1] ?? tabs[index - 1]) : undefined
    const hadFocus = self.current?.contains(document.activeElement) ?? false
    onClose()
    if (!hadFocus || !neighbour) return
    requestAnimationFrame(() => {
      const lost = !document.activeElement || document.activeElement === document.body
      if (neighbour.isConnected && lost) neighbour.focus()
    })
  }

  return (
    <div
      ref={self}
      data-slot="dock-tab"
      data-closable={onClose ? "" : undefined}
      className={cn("pk-dock-tab group/dock-tab relative flex shrink-0 items-center", className)}
    >
      <TabsPrimitive.Tab
        data-slot="dock-tab-trigger"
        value={value}
        title={text}
        aria-keyshortcuts={onClose ? "Delete" : undefined}
        className="pk-dock-tab-trigger flex h-full min-w-0 items-center outline-none [&_svg]:pointer-events-none [&_svg]:shrink-0"
        onKeyDown={(event) => {
          if (onClose && (event.key === "Delete" || event.key === "Backspace")) {
            event.preventDefault()
            close()
          }
        }}
        onAuxClick={(event) => {
          if (onClose && event.button === 1) {
            event.preventDefault()
            close(true)
          }
        }}
        {...props}
      >
        {React.Children.map(children, (child) =>
          typeof child === "string" ? <span className="min-w-0 truncate">{child}</span> : child
        )}
      </TabsPrimitive.Tab>
      {onClose && (
        <button
          type="button"
          tabIndex={-1}
          aria-hidden
          data-slot="dock-tab-close"
          aria-label={label}
          title={label}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => close(true)}
          className="pk-dock-tab-close flex shrink-0 items-center justify-center"
        >
          <XIcon />
        </button>
      )}
    </div>
  )
}

/**
 * The cluster at the header's end: add, fullscreen, hide. Ghost `icon-sm` buttons, the size of
 * every bar action in the dock (a sub-bar's included), so neighbouring glyphs read as one set.
 */
function DockActions({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dock-actions"
      className={cn("pk-dock-actions ms-auto flex shrink-0 items-center", className)}
      {...props}
    />
  )
}

/**
 * A panel's own bar under the dock's header (a file's breadcrumb, a terminal's tabs, a browser's
 * address row). It has the height of every pane header (`--pane-header-height`) and the same
 * hairline, so the bars of two panes side by side end on one line. `size="sm"` is a 36px strip,
 * the height of a bottom dock's header, for a panel whose bar has no neighbour to line up with.
 * Put it first in a DockContent laid out as a column, or between the header and the content.
 *
 * It pads to the dock's gutter (`--dock-gutter`), the edge every panel body uses too. Its actions
 * are ghost `icon-sm` buttons, as in the header; one at either end pulls out by its inset so the
 * glyph lines up with the text under it.
 */
function DockSubBar({
  className,
  size = "default",
  ...props
}: React.ComponentProps<"div"> & {
  /** `sm` is a 36px strip instead of the pane-header height. */
  size?: "default" | "sm"
}) {
  return (
    <div
      data-slot="dock-sub-bar"
      data-size={size}
      className={cn("pk-dock-sub-bar flex min-w-0 shrink-0 items-center", className)}
      {...props}
    />
  )
}

/** One tab's body. It stays mounted while another tab or the dock itself is hidden. */
function DockContent({ className, keepMounted = true, style, ref, ...props }: TabsPrimitive.Panel.Props) {
  // Switching tabs fades through, as Tabs does: the old body fades out, lifted out of the flow at
  // its last place, and the new one fades in where it was once the old one has nearly gone.
  const panelRef = React.useRef<HTMLDivElement>(null)
  const placeStyle = useLeavePlace(panelRef, style)
  const composedRef = useComposedRefs(ref, panelRef)
  return (
    <TabsPrimitive.Panel
      ref={composedRef}
      data-slot="dock-content"
      keepMounted={keepMounted}
      className={cn(
        "pk-dock-content min-h-0 flex-1 overflow-auto outline-none data-hidden:hidden",
        panelFadeThrough,
        className
      )}
      style={placeStyle}
      {...props}
    />
  )
}

/**
 * Hides the dock (`onOpenChange(false)`): a ghost `icon-sm` button with a close glyph by default,
 * the size of every bar action in the dock.
 */
function DockClose({
  onClick,
  children,
  variant = "ghost",
  size = "icon-sm",
  ...props
}: React.ComponentProps<typeof Button>) {
  const t = useKitStrings()
  const { setOpen } = useDock()
  return (
    <Button
      data-slot="dock-close"
      variant={variant}
      size={size}
      onClick={(event) => {
        onClick?.(event)
        if (!event.defaultPrevented) setOpen(false)
      }}
      {...props}
    >
      {children ?? (
        <>
          <XIcon />
          <span className="sr-only">{t.close}</span>
        </>
      )}
    </Button>
  )
}

/**
 * The edge between the dock and the page: drag it, or focus it and use the arrow keys, to size the
 * dock. It writes `--dock-size` on the dock while it moves; `onValueCommitted` gets the size in px
 * once per gesture, to store and hand back as `style={{ "--dock-size": "320px" }}`.
 */
function DockResizeHandle({
  className,
  min = 120,
  max = 720,
  step = 16,
  onValueChange,
  onValueCommitted,
  onPointerDown,
  onKeyDown,
  ...props
}: Omit<React.ComponentProps<"div">, "children"> & {
  min?: number
  /** The largest size in px; never more than 70% of the window. */
  max?: number
  step?: number
  onValueChange?: (size: number) => void
  onValueCommitted?: (size: number) => void
}) {
  const t = useKitStrings()
  const { side, open } = useDock()
  const ref = React.useRef<HTMLDivElement>(null)
  const [size, setSize] = React.useState<number | null>(null)
  const dock = () => ref.current?.closest<HTMLElement>('[data-slot="dock"]') ?? null
  // The inner part is laid out at the open size from the first frame; the dock's own box may still
  // be growing (just reopened), and reading it then would size the dock to the box in flight.
  const measure = () => {
    const box = dock()?.querySelector('[data-slot="dock-inner"]')?.getBoundingClientRect()
    return box ? Math.round(side === "bottom" ? box.height : box.width) : min
  }
  const bound = (px: number) => {
    const limit = (side === "bottom" ? window.innerHeight : window.innerWidth) * 0.7
    return Math.round(Math.min(Math.min(max, limit), Math.max(min, px)))
  }
  const apply = (px: number) => {
    dock()?.style.setProperty("--dock-size", `${px}px`)
    setSize(px)
    onValueChange?.(px)
    return px
  }
  React.useLayoutEffect(() => {
    if (!open) return
    const root = dock()
    const raw = root?.style.getPropertyValue("--dock-size").trim()
    if (raw && raw.endsWith("px")) {
      const parsed = Math.round(parseFloat(raw))
      if (Number.isFinite(parsed) && parsed > 0) {
        setSize(parsed)
        return
      }
    }
    if (!hasNativeRO()) {
      setSize(measure())
      return
    }
    const raf = requestAnimationFrame(() => setSize(measure()))
    return () => cancelAnimationFrame(raf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  if (!open) return null
  return (
    <div
      ref={ref}
      role="separator"
      tabIndex={0}
      aria-orientation={side === "bottom" ? "horizontal" : "vertical"}
      aria-label={t.resizePanel}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={size ?? undefined}
      data-slot="dock-resize-handle"
      className={cn(
        "pk-dock-resize-handle absolute z-20 touch-none in-data-[side=bottom]:inset-x-0 in-data-[side=bottom]:top-0 in-data-[side=bottom]:h-1.5 in-data-[side=right]:inset-y-0 in-data-[side=right]:start-0 in-data-[side=right]:w-1.5",
        className
      )}
      onPointerDown={(event) => {
        onPointerDown?.(event)
        const root = dock()
        if (event.defaultPrevented || event.button !== 0 || !root) return
        event.preventDefault()
        const handle = event.currentTarget
        handle.setPointerCapture(event.pointerId)
        root.setAttribute("data-resizing", "")
        const box = root.getBoundingClientRect()
        const start = side === "bottom" ? box.height : box.width
        let last = start
        const move = (e: PointerEvent) => {
          last = apply(bound(side === "bottom" ? box.bottom - e.clientY : box.right - e.clientX))
        }
        const up = () => {
          root.removeAttribute("data-resizing")
          handle.removeEventListener("pointermove", move)
          handle.removeEventListener("pointerup", up)
          handle.removeEventListener("pointercancel", up)
          if (last !== start) onValueCommitted?.(last)
        }
        handle.addEventListener("pointermove", move)
        handle.addEventListener("pointerup", up)
        handle.addEventListener("pointercancel", up)
      }}
      onKeyDown={(event) => {
        onKeyDown?.(event)
        if (event.defaultPrevented) return
        const current = size ?? measure()
        const grow = side === "bottom" ? "ArrowUp" : "ArrowLeft"
        const shrink = side === "bottom" ? "ArrowDown" : "ArrowRight"
        const next =
          event.key === grow
            ? current + step
            : event.key === shrink
              ? current - step
              : event.key === "Home"
                ? min
                : event.key === "End"
                  ? max
                  : null
        if (next === null) return
        event.preventDefault()
        const committed = apply(bound(next))
        onValueCommitted?.(committed)
      }}
      {...props}
    />
  )
}

export {
  Dock,
  DockHeader,
  DockTabList,
  DockTab,
  DockActions,
  DockSubBar,
  DockContent,
  DockClose,
  DockResizeHandle,
  useDock,
  type DockSide,
}
