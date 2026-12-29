"use client"

import * as React from "react"
import { ChevronLeftIcon } from "lucide-react"
import { part } from "../lib/part"
import { useScrollFade } from "../lib/scroll"
import { useComposedRefs } from "../lib/text"
import { cn } from "../lib/utils"
import { Button } from "./button"

const ListDetailContext = React.createContext<() => void>(() => {})

/**
 * A page of two columns: a list of places at the start and the one chosen beside it. It asks its own
 * width, not the window's: under 32rem one of the two shows at a time, the list, or with `open` the
 * detail, whose ListDetailBack leads to the list again. Side by side `open` changes nothing to see:
 * it holds what the person opened, so a page that gets narrow keeps it on screen.
 */
function ListDetail({
  open = false,
  onOpenChange,
  className,
  children,
  onFocus,
  onBlur,
  ...props
}: Omit<React.ComponentProps<"div">, "ref"> & {
  /** Narrow, whether the detail shows instead of the list. */
  open?: boolean
  /** Asked with `false` when ListDetailBack is pressed. */
  onOpenChange?: (open: boolean) => void
}) {
  const latest = React.useRef(onOpenChange)
  latest.current = onOpenChange
  const back = React.useCallback(() => latest.current?.(false), [])
  // The column that goes takes the focus with it: it lands on the way back, or on the row left from.
  const ref = React.useRef<HTMLDivElement>(null)
  const was = React.useRef(open)
  React.useLayoutEffect(() => {
    if (was.current === open) return
    was.current = open
    const root = ref.current!
    const button = root.querySelector<HTMLElement>("[data-slot=list-detail-back]")
    const list = root.querySelector("[data-slot=list-detail-list]")
    const at = document.activeElement
    if (open && list?.contains(at) && button?.checkVisibility()) button.focus({ preventScroll: true })
    else if (!open && at === button) list?.querySelector<HTMLElement>("[data-active]")?.focus()
  }, [open])
  // The width hides a column too, as a sidebar opens beside the page. The browser drops the focus of
  // what it hides without a word, so the last element that had it is kept here.
  const last = React.useRef<Element | null>(null)
  React.useEffect(() => {
    const root = ref.current!
    const seen = new ResizeObserver(() => {
      const at = last.current
      const isLost = document.activeElement === document.body || document.activeElement === at
      if (!at?.isConnected || !isLost || at.checkVisibility()) return
      const button = root.querySelector<HTMLElement>("[data-slot=list-detail-back]")
      const list = root.querySelector("[data-slot=list-detail-list]")
      if (list?.contains(at) && button?.checkVisibility()) button.focus({ preventScroll: true })
      else if (at === button) list?.querySelector<HTMLElement>("[data-active]")?.focus({ preventScroll: true })
    })
    seen.observe(root)
    return () => seen.disconnect()
  }, [])
  return (
    <ListDetailContext value={back}>
      <div
        ref={ref}
        data-slot="list-detail"
        data-open={open ? "" : undefined}
        onFocus={(event) => {
          onFocus?.(event)
          last.current = event.target
        }}
        onBlur={(event) => {
          onBlur?.(event)
          // Left for something else, or for the page's ground by a press: not lost.
          if (event.target.getClientRects().length) last.current = null
        }}
        className={cn("@container/list-detail w-full min-w-0", className)}
        {...props}
      >
        <div className="flex items-start gap-4 @[40rem]/list-detail:gap-6 @[56rem]/list-detail:gap-12">{children}</div>
      </div>
    </ListDetailContext>
  )
}

/**
 * The list: 13rem beside the detail, or 10rem where the two have less than 40rem. It stays in view
 * while the page scrolls, and scrolls by itself when it is taller than the window. Its rows are a
 * SidebarMenu's.
 */
function ListDetailList({ className, ref, ...props }: React.ComponentProps<"nav">) {
  const setRef = useComposedRefs(useScrollFade<HTMLElement>("y"), ref)
  return (
    <nav
      ref={setRef}
      data-slot="list-detail-list"
      className={cn(
        "pk-list-detail-list w-full shrink-0 @max-lg/list-detail:in-[[data-slot=list-detail][data-open]]:hidden @lg/list-detail:sticky @lg/list-detail:top-0 @lg/list-detail:-m-0.5 @lg/list-detail:w-40 @[40rem]/list-detail:w-53 @lg/list-detail:p-0.5 @lg/list-detail:scroll-fade-y @lg/list-detail:overflow-y-auto",
        className,
      )}
      {...props}
    />
  )
}

/** The chosen one: what is left of the width, or all of it. Hidden it stays, with what was typed. */
const ListDetailContent = part(
  "div",
  "pk-list-detail-content",
  "min-w-0 flex-1 @max-lg/list-detail:in-[[data-slot=list-detail]:not([data-open])]:hidden",
)

/** The way back to the list, there only while the detail stands alone. Its words name the list. */
function ListDetailBack({ className, onClick, children, ...props }: React.ComponentProps<typeof Button>) {
  const back = React.useContext(ListDetailContext)
  return (
    <Button
      data-slot="list-detail-back"
      variant="ghost"
      size="sm"
      className={cn("-ms-2 mb-2 text-muted-foreground @lg/list-detail:hidden", className)}
      onClick={(event) => {
        onClick?.(event)
        if (!event.defaultPrevented) back()
      }}
      {...props}
    >
      <ChevronLeftIcon data-icon="inline-start" />
      {children}
    </Button>
  )
}

export { ListDetail, ListDetailList, ListDetailContent, ListDetailBack }
