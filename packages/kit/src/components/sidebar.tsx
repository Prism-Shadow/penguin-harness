"use client"

import { PanelLeftIcon, SearchIcon } from "lucide-react"
import * as React from "react"
import { flushSync } from "react-dom"
import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { cva, type VariantProps } from "class-variance-authority"
import { hasChildElement, incrementFlag, useAncestorFlag } from "../lib/dom-flag"
import { useResizeHandle } from "../lib/resize-handle"
import { useScrollFade } from "../lib/scroll"
import { truncateText, useComposedRefs, useOverflowTitle } from "../lib/text"
import { cn } from "../lib/utils"
import { useIndicator } from "../lib/indicator"
import { useKitStrings } from "./kit-provider"

import { useIsMobile } from "../hooks/use-mobile"
import { Button } from "./button"
import { Input } from "./input"
import { SearchInput } from "./search-input"
import { Separator } from "./separator"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "./sheet"
import { Skeleton } from "./skeleton"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "./tooltip"

const SIDEBAR_COOKIE_NAME = "sidebar_state"
const SIDEBAR_COOKIE_MAX_AGE = 60 * 60 * 24 * 7
const SIDEBAR_WIDTH = "16rem"
const SIDEBAR_WIDTH_MOBILE = "18rem"
const SIDEBAR_WIDTH_ICON = "3rem"
const SIDEBAR_KEYBOARD_SHORTCUT = "b"

type SidebarContextProps = {
  state: "expanded" | "collapsed"
  open: boolean
  setOpen: (open: boolean) => void
  openMobile: boolean
  setOpenMobile: (open: boolean) => void
  isMobile: boolean
  toggleSidebar: () => void
}

/** For the kit's own parts; an app reads `useSidebar`. */
export const SidebarContext = React.createContext<SidebarContextProps | null>(null)

/** Whether the sidebar is collapsed on screen, for what asks at an event: it stays the same object,
 * so reading it renders nothing as the sidebar collapses. */
const SidebarCollapsedRef = React.createContext<React.RefObject<boolean>>({ current: false })

/**
 * The mobile sheet is portaled out of the provider's element, so it cannot inherit a
 * `--sidebar-width-mobile` set in the provider's `style`. The provider passes that value down here
 * instead; without one the sheet falls back to the variable on :root, then to 18rem.
 */
const SidebarMobileWidthContext = React.createContext<string | undefined>(undefined)

function useSidebar() {
  const context = React.useContext(SidebarContext)
  if (!context) {
    throw new Error("useSidebar must be used within a SidebarProvider.")
  }

  return context
}

/**
 * Collapsing the sidebar (to icons, or off-canvas) hides some of its controls: a menu action, a
 * sub-menu, the whole panel. If one of them has focus, the browser drops focus to <body> and the
 * next Tab starts from the top of the page. Called just before a toggle: once the new state has
 * rendered, focus that was inside the sidebar and is now hidden moves to the item's own menu
 * button if it is still shown, else to the sidebar trigger.
 */
function keepFocusThroughCollapse() {
  if (typeof document === "undefined") return
  const previous = document.activeElement
  if (!(previous instanceof HTMLElement) || !previous.closest('[data-slot="sidebar"]')) return
  const shown = (el: Element | null): el is HTMLElement =>
    el instanceof HTMLElement &&
    el.getClientRects().length > 0 &&
    getComputedStyle(el).visibility !== "hidden" &&
    !el.closest("[inert]")
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      if (document.activeElement !== previous && document.activeElement !== document.body) return
      if (shown(previous) && !previous.closest('[data-collapsible="offcanvas"]')) return
      const itemButton = previous
        .closest('[data-sidebar="menu-item"]')
        ?.querySelector('[data-sidebar="menu-button"]')
      const target = shown(itemButton ?? null) && !itemButton?.closest('[data-collapsible="offcanvas"]')
        ? itemButton
        : document.querySelector('[data-sidebar="trigger"]')
      if (target instanceof HTMLElement) target.focus({ preventScroll: true })
    })
  )
}

function SidebarProvider({
  defaultOpen = true,
  open: openProp,
  onOpenChange: setOpenProp,
  keyboardShortcut = SIDEBAR_KEYBOARD_SHORTCUT,
  className,
  style,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  defaultOpen?: boolean
  open?: boolean
  onOpenChange?: (open: boolean) => void
  /** The key that toggles the sidebar with Cmd (macOS) or Ctrl. `false` turns the shortcut off. */
  keyboardShortcut?: string | false
}) {
  const isMobile = useIsMobile()
  const [openMobile, setOpenMobile] = React.useState(false)

  // This is the internal state of the sidebar.
  // We use openProp and setOpenProp for control from outside the component.
  const [_open, _setOpen] = React.useState(defaultOpen)
  const open = openProp ?? _open
  const setOpen = React.useCallback(
    (value: boolean | ((value: boolean) => boolean)) => {
      const openState = typeof value === "function" ? value(open) : value
      if (setOpenProp) {
        setOpenProp(openState)
      } else {
        _setOpen(openState)
      }

      // This sets the cookie to keep the sidebar state.
      document.cookie = `${SIDEBAR_COOKIE_NAME}=${openState}; path=/; max-age=${SIDEBAR_COOKIE_MAX_AGE}`
    },
    [setOpenProp, open]
  )

  // Helper to toggle the sidebar.
  const toggleSidebar = React.useCallback(() => {
    if (isMobile) return setOpenMobile((open) => !open)
    keepFocusThroughCollapse()
    return setOpen((open) => !open)
  }, [isMobile, setOpen, setOpenMobile])

  // Adds a keyboard shortcut to toggle the sidebar.
  React.useEffect(() => {
    if (keyboardShortcut === false) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        // Autofill fires keydown events without a key.
        typeof event.key === "string" &&
        event.key.toLowerCase() === keyboardShortcut.toLowerCase() &&
        (event.metaKey || event.ctrlKey)
      ) {
        event.preventDefault()
        toggleSidebar()
      }
    }

    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [toggleSidebar, keyboardShortcut])

  // We add a state so that we can do data-state="expanded" or "collapsed".
  // This makes it easier to style the sidebar with Tailwind classes.
  const state = open ? "expanded" : "collapsed"

  const contextValue = React.useMemo<SidebarContextProps>(
    () => ({
      state,
      open,
      setOpen,
      isMobile,
      openMobile,
      setOpenMobile,
      toggleSidebar,
    }),
    [state, open, setOpen, isMobile, openMobile, setOpenMobile, toggleSidebar]
  )

  const collapsedRef = React.useRef(false)
  React.useLayoutEffect(() => {
    collapsedRef.current = !open && !isMobile
  }, [open, isMobile])

  const mobileWidth = (style as Record<string, unknown> | undefined)?.[
    "--sidebar-width-mobile"
  ]

  const hasInset = hasChildElement(
    children,
    (el) => el.type === Sidebar && el.props.variant === "inset",
    true,
  )

  return (
    <SidebarContext.Provider value={contextValue}>
      <SidebarCollapsedRef.Provider value={collapsedRef}>
      <SidebarMobileWidthContext.Provider
        value={mobileWidth == null ? undefined : String(mobileWidth)}
      >
        <div
          data-slot="sidebar-wrapper"
          data-has-inset={hasInset ? "" : undefined}
          style={
            {
              "--sidebar-width": SIDEBAR_WIDTH,
              "--sidebar-width-icon": SIDEBAR_WIDTH_ICON,
              ...style,
            } as React.CSSProperties
          }
          className={cn(
            "group/sidebar-wrapper flex min-h-svh w-full data-[has-inset]:bg-sidebar",
            className
          )}
          {...props}
        >
          {children}
        </div>
      </SidebarMobileWidthContext.Provider>
      </SidebarCollapsedRef.Provider>
    </SidebarContext.Provider>
  )
}

function Sidebar(
  allProps: React.ComponentProps<"div"> & {
    side?: "left" | "right"
    variant?: "sidebar" | "floating" | "inset"
    collapsible?: "offcanvas" | "icon" | "none"
    /**
     * `expanded` keeps the expanded layout while collapsed: the app draws the collapsed sidebar over
     * it from `useSidebar`, and collapsing restyles nothing inside.
     */
    layout?: "state" | "expanded"
  },
) {
  const {
    side = "left",
    variant = "sidebar",
    collapsible = "offcanvas",
    layout = "state",
    className,
    children,
    dir,
    ...props
  } = allProps
  const t = useKitStrings()
  const { isMobile, state: actual, openMobile, setOpenMobile } = useSidebar()
  const state = layout === "expanded" ? "expanded" : actual
  // On the two boxes that get narrower, and not on the sidebar: nothing inside is styled by it.
  const folded = state !== actual ? "" : undefined
  const mobileWidth = React.useContext(SidebarMobileWidthContext)
  const sidebarRef = React.useRef<HTMLDivElement>(null)
  const sheetRef = React.useRef<HTMLDivElement>(null)
  useAncestorFlag(sidebarRef, '[data-slot="sidebar-wrapper"]', "data-has-inset", variant === "inset")

  if (collapsible === "none") {
    return (
      <aside
        aria-label={t.sidebar}
        data-slot="sidebar"
        className={cn(
          "flex h-full w-(--sidebar-width) flex-col bg-sidebar text-sidebar-foreground",
          className
        )}
        {...props}
      >
        {children}
      </aside>
    )
  }

  if (isMobile) {
    return (
      <Sheet open={openMobile} onOpenChange={setOpenMobile} {...props}>
        <SheetContent
          dir={dir}
          data-sidebar="sidebar"
          data-slot="sidebar"
          data-mobile="true"
          className="w-(--sidebar-width) bg-sidebar p-0 text-sidebar-foreground [&>button]:hidden"
          style={
            {
              "--sidebar-width":
                mobileWidth ?? `var(--sidebar-width-mobile, ${SIDEBAR_WIDTH_MOBILE})`,
            } as React.CSSProperties
          }
          side={side}
          ref={sheetRef}
          // The sheet itself, not its first row: a row's tooltip opens with the keyboard's focus,
          // and would cover the rows beside it before anyone asked.
          initialFocus={sheetRef}
          // A place chosen in the sheet lies behind it. A row that opens a menu, folds or is
          // disabled leaves the sheet open, and so does a click in a dialog opened from here, which
          // React passes up through its portal.
          onClick={(event) => {
            const row = (event.target as Element).closest("a[href], [data-destination]")
            if (row && event.currentTarget.contains(row) && !row.matches("[aria-haspopup], [aria-expanded], [aria-disabled=true]")) setOpenMobile(false)
          }}
        >
          <SheetHeader className="sr-only">
            <SheetTitle>{t.sidebar}</SheetTitle>
            <SheetDescription>{t.sidebarDescription}</SheetDescription>
          </SheetHeader>
          <div className="flex h-full w-full flex-col">{children}</div>
        </SheetContent>
      </Sheet>
    )
  }

  return (
    <div
      ref={sidebarRef}
      className="group peer hidden text-sidebar-foreground md:block"
      data-state={state}
      data-collapsible={state === "collapsed" ? collapsible : ""}
      data-variant={variant}
      data-side={side}
      data-slot="sidebar"
    >
      {/* This is what handles the sidebar gap on desktop */}
      <div
        data-slot="sidebar-gap"
        data-folded={folded}
        className={cn(
          "pk-sidebar-gap relative w-(--sidebar-width) bg-transparent data-folded:w-(--sidebar-width-icon)",
          "group-data-[collapsible=offcanvas]:w-0",
          "group-data-[side=right]:rotate-180",
          variant === "floating" || variant === "inset"
            ? "group-data-[collapsible=icon]:w-[calc(var(--sidebar-width-icon)+(--spacing(4)))]"
            : "group-data-[collapsible=icon]:w-(--sidebar-width-icon)"
        )}
      />
      {/* A landmark, so its contents are not loose on the page (axe region); a caller's
          aria-label, or a nav inside it, names what it holds. */}
      <aside
        aria-label={t.sidebar}
        data-slot="sidebar-container"
        data-side={side}
        data-folded={folded}
        className={cn(
          "pk-sidebar-container fixed top-(--sidebar-top,0px) bottom-0 z-10 hidden h-svh w-(--sidebar-width) data-folded:w-(--sidebar-width-icon) data-[side=left]:left-0 data-[side=left]:group-data-[collapsible=offcanvas]:-translate-x-full data-[side=right]:right-0 data-[side=right]:group-data-[collapsible=offcanvas]:translate-x-full md:flex",
          // Adjust the padding for floating and inset variants.
          variant === "floating" || variant === "inset"
            ? "p-2 group-data-[collapsible=icon]:w-[calc(var(--sidebar-width-icon)+(--spacing(4))+2px)]"
            : "group-data-[collapsible=icon]:w-(--sidebar-width-icon) group-data-[side=left]:border-r-[length:var(--sidebar-line,1px)] group-data-[side=right]:border-l-[length:var(--sidebar-line,1px)]",
          className
        )}
        {...props}
      >
        <div
          data-sidebar="sidebar"
          data-slot="sidebar-inner"
          className="pk-sidebar-inner flex size-full flex-col"
        >
          {children}
        </div>
      </aside>
    </div>
  )
}

/**
 * What a `Sidebar layout="expanded"` holds: one column that is laid out once, at the open width, and
 * cut as the sidebar folds. `SidebarOpenOnly` and `SidebarRailOnly` in it show in one state only.
 * An app that moves the fold itself sets `data-folding` on it for that time: both then show.
 */
function SidebarColumn({ className, ...props }: React.ComponentProps<"div">) {
  const { isMobile, state } = useSidebar()
  if (isMobile) return <div className={cn("flex min-h-0 flex-1 flex-col", className)} {...props} />
  return (
    <div
      data-slot="sidebar-column"
      data-sidebar-layout="expanded"
      data-fold={state === "collapsed" ? "folded" : "open"}
      className={cn(
        // Cut, not scrolled: bringing a row into view must not slide the column sideways. One pixel
        // short of the line beside it, which it would paint over.
        "flex min-h-0 min-w-0 flex-1 flex-col overflow-clip [clip-path:inset(0_1px)]",
        className
      )}
      {...props}
    />
  )
}

/**
 * Shown while the sidebar is open: it keeps its place and its state while folded, out of reach of
 * the keyboard. `list` is for a long one, thousands of elements: it is skipped instead of hidden,
 * which restyles nothing in it.
 */
function SidebarOpenOnly({
  list = false,
  render,
  ...props
}: useRender.ComponentProps<"div"> & { list?: boolean }) {
  return useRender({
    defaultTagName: "div",
    props,
    render,
    state: { only: "open", list },
  })
}

/** Shown while the sidebar is folded to its icons, over the place of what the open one shows there. */
function SidebarRailOnly({ render, ...props }: useRender.ComponentProps<"div">) {
  return useRender({ defaultTagName: "div", props, render, state: { only: "rail" } })
}

/** Toggles the sidebar. Its children replace the default panel icon, for an app whose sidebar draws
 * its icons from another set (DESIGN.md §Iconography: one component, one icon set). Right to left,
 * the icon is mirrored, yours too. */
function SidebarTrigger({
  className,
  onClick,
  children,
  ...props
}: React.ComponentProps<typeof Button>) {
  const t = useKitStrings()
  const { toggleSidebar, isMobile, open, openMobile } = useSidebar()

  return (
    <Button
      data-sidebar="trigger"
      data-slot="sidebar-trigger"
      variant="ghost"
      size="icon-sm"
      // On a phone it opens the sidebar as a sheet, a dialog; elsewhere it folds the column.
      aria-expanded={isMobile ? openMobile : open}
      aria-haspopup={isMobile ? "dialog" : undefined}
      className={cn("pk-sidebar-trigger", className)}
      onClick={(event) => {
        onClick?.(event)
        toggleSidebar()
      }}
      {...props}
    >
      {children ?? <PanelLeftIcon />}
      <span className="sr-only">{t.toggleSidebar}</span>
    </Button>
  )
}

function SidebarRail({ className, ...props }: React.ComponentProps<"button">) {
  const t = useKitStrings()
  const { toggleSidebar } = useSidebar()

  return (
    <button
      data-sidebar="rail"
      data-slot="sidebar-rail"
      aria-label={t.toggleSidebar}
      tabIndex={-1}
      onClick={toggleSidebar}
      title={t.toggleSidebar}
      className={cn(
        "pk-sidebar-rail absolute inset-y-0 z-20 hidden w-4 transition-[translate,background-color] group-data-[side=left]:-right-4 group-data-[side=right]:left-0 after:absolute after:inset-y-0 after:start-1/2 after:w-0.5 sm:flex ltr:-translate-x-1/2 rtl:-translate-x-1/2",
        "in-data-[side=left]:cursor-w-resize in-data-[side=right]:cursor-e-resize",
        "[[data-side=left][data-state=collapsed]_&]:cursor-e-resize [[data-side=right][data-state=collapsed]_&]:cursor-w-resize",
        "group-data-[collapsible=offcanvas]:translate-x-0 group-data-[collapsible=offcanvas]:after:left-full hover:group-data-[collapsible=offcanvas]:bg-sidebar",
        "[[data-side=left][data-collapsible=offcanvas]_&]:-right-2",
        "[[data-side=right][data-collapsible=offcanvas]_&]:-left-2",
        className
      )}
      {...props}
    />
  )
}

function SidebarInset({
  className,
  render,
  ...props
}: useRender.ComponentProps<"main"> & React.ComponentProps<"main">) {
  // The page's <main> by default; `render={<div />}` when the layout already has one.
  return useRender({
    defaultTagName: "main",
    props: mergeProps<"main">(
      {
        className: cn("pk-sidebar-inset relative flex w-full min-w-0 flex-1 flex-col", className),
      },
      props
    ),
    render,
    state: {
      slot: "sidebar-inset",
    },
  })
}

function SidebarInput({
  className,
  ...props
}: React.ComponentProps<typeof Input>) {
  return (
    <Input
      data-slot="sidebar-input"
      data-sidebar="input"
      className={cn("pk-sidebar-input", className)}
      {...props}
    />
  )
}

function SidebarHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sidebar-header"
      data-sidebar="header"
      className={cn("pk-sidebar-header flex flex-col", className)}
      {...props}
    />
  )
}

function SidebarFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sidebar-footer"
      data-sidebar="footer"
      className={cn("pk-sidebar-footer flex flex-col", className)}
      {...props}
    />
  )
}

function SidebarSeparator({
  className,
  ...props
}: React.ComponentProps<typeof Separator>) {
  return (
    <Separator
      data-slot="sidebar-separator"
      data-sidebar="separator"
      className={cn("pk-sidebar-separator bg-sidebar-border data-horizontal:w-auto", className)}
      {...props}
    />
  )
}

function SidebarContent({
  className,
  ref,
  keepRows = false,
  ...props
}: React.ComponentProps<"div"> & {
  /** In a `SidebarColumn`: its rows with an `icon` stay in the folded sidebar, as long as that is wide. */
  keepRows?: boolean
}) {
  const fadeRef = useScrollFade<HTMLDivElement>("y")
  return (
    <div
      ref={useComposedRefs(ref, fadeRef)}
      data-slot="sidebar-content"
      data-sidebar="content"
      data-keep-rows={keepRows ? "" : undefined}
      className={cn(
        "pk-sidebar-content flex min-h-0 flex-1 flex-col overflow-auto sidebar-icon:overflow-hidden",
        className
      )}
      {...props}
    />
  )
}

function SidebarGroup(allProps: React.ComponentProps<"div">) {
  const { className, children, ...props } = allProps
  const hasAction = hasChildElement(children, (el) => el.type === SidebarGroupAction)
  return (
    <div
      data-slot="sidebar-group"
      data-sidebar="group"
      data-has-action={hasAction ? "" : undefined}
      className={cn(
        "pk-sidebar-group relative flex w-full min-w-0 flex-col",
        className
      )}
      {...props}
    >
      {children}
    </div>
  )
}

function SidebarGroupLabel({
  className,
  render,
  children,
  ...props
}: useRender.ComponentProps<"div"> & React.ComponentProps<"div">) {
  return useRender({
    defaultTagName: "div",
    props: mergeProps<"div">(
      {
        className: cn(
          "pk-sidebar-group-label flex min-w-0 shrink-0 items-center outline-hidden [&>svg]:shrink-0",
          className
        ),
        // One line: a long label ends in an ellipsis and keeps its full text as a title.
        children: truncateText(children, undefined, { titled: props.title == null }),
      },
      props
    ),
    render,
    state: {
      slot: "sidebar-group-label",
      sidebar: "group-label",
    },
  })
}

function SidebarGroupAction(
  allProps: useRender.ComponentProps<"button"> & React.ComponentProps<"button">,
) {
  const { className, render, ref, ...props } = allProps
  const localRef = React.useRef<HTMLButtonElement>(null)
  const composedRef = useComposedRefs(localRef, ref)
  React.useLayoutEffect(() => {
    const parent = localRef.current?.parentElement
    if (parent?.getAttribute("data-sidebar") !== "group") return
    return incrementFlag(parent, "data-has-action")
  }, [])
  return useRender({
    defaultTagName: "button",
    ref: composedRef,
    props: mergeProps<"button">(
      {
        className: cn(
          "pk-sidebar-group-action flex aspect-square items-center justify-center outline-hidden transition-transform sidebar-icon:hidden after:absolute after:-inset-2 md:after:inset-[calc(50%-var(--spacing-click)/2)] [&>svg]:shrink-0",
          className
        ),
      },
      props
    ),
    render,
    state: {
      slot: "sidebar-group-action",
      sidebar: "group-action",
    },
  })
}

function SidebarGroupContent({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sidebar-group-content"
      data-sidebar="group-content"
      className={cn("pk-sidebar-group-content w-full", className)}
      {...props}
    />
  )
}

/**
 * `indicator`: the current item's fill is one pill that slides between rows, as Segmented's chip
 * does. It stands on a row's own button, never on a sub-item under it. `compact`: the rows of a
 * dense list (`SidebarMenuButton size="compact"`) stand half a unit apart.
 */
function SidebarMenu({
  indicator,
  compact,
  ...props
}: React.ComponentProps<"ul"> & { indicator?: boolean; compact?: boolean }) {
  const list = { ...props, "data-compact": compact || undefined }
  return indicator ? <SidebarIndicatorMenu {...list} /> : <SidebarMenuList {...list} />
}

function SidebarIndicatorMenu({ className, ref, children, ...props }: React.ComponentProps<"ul">) {
  const root = React.useRef<HTMLUListElement>(null)
  const fill = React.useRef<HTMLLIElement>(null)
  useIndicator(root, fill, ":scope>li>[data-active]", true)
  return (
    <SidebarMenuList ref={useComposedRefs(ref, root)} className={cn("relative isolate", className)} {...props}>
      <li ref={fill} role="none" aria-hidden className="pk-sidebar-menu-indicator" />
      {children}
    </SidebarMenuList>
  )
}

function SidebarMenuList({ className, ...props }: React.ComponentProps<"ul">) {
  return (
    <ul
      data-slot="sidebar-menu"
      data-sidebar="menu"
      className={cn("pk-sidebar-menu flex w-full min-w-0 flex-col", className)}
      {...props}
    />
  )
}

function SidebarMenuItem(allProps: React.ComponentProps<"li">) {
  const { className, children, ...props } = allProps
  const hasAction = hasChildElement(children, (el) => el.type === SidebarMenuAction, true)
  const hasBadge = hasChildElement(children, (el) => el.type === SidebarMenuBadge, true)
  return (
    <li
      data-slot="sidebar-menu-item"
      data-sidebar="menu-item"
      data-has-action={hasAction ? "" : undefined}
      data-has-badge={hasBadge ? "" : undefined}
      className={cn("group/menu-item relative has-[:focus-visible]:[--menu-item-focused:1]", className)}
      {...props}
    >
      {children}
    </li>
  )
}

const sidebarMenuButtonVariants = cva(
  "pk-sidebar-menu-button peer/menu-button group/menu-button flex w-full items-center overflow-hidden outline-hidden disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0 [&>span:last-child]:truncate",
  {
    variants: {
      variant: {
        default: "pk-sidebar-menu-button-variant-default",
        outline: "pk-sidebar-menu-button-variant-outline",
        filled: "pk-sidebar-menu-button-variant-filled",
      },
      size: {
        default: "pk-sidebar-menu-button-size-default",
        sm: "pk-sidebar-menu-button-size-sm",
        compact: "pk-sidebar-menu-button-size-compact",
        lg: "pk-sidebar-menu-button-size-lg",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

/** A menu button's tooltip, which shows only while the sidebar is collapsed to icons unless its
 * caller says otherwise. It reads the state apart from the button, which then stands through a fold. */
function SidebarMenuTooltip(props: React.ComponentProps<typeof TooltipContent>) {
  const { isMobile, state } = useSidebar()
  return <TooltipContent side="right" align="center" hidden={state !== "collapsed" || isMobile} {...props} />
}

/**
 * A row's icon in a cell of its own, as `SidebarMenuButton icon` draws it: as wide as the sidebar
 * folded to its icons leaves, so the icon stands in the same place in both. On its own beside what
 * is no such button, a search field's magnifier.
 */
function SidebarMenuIcon({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="sidebar-menu-icon"
      className={cn(
        "relative grid h-full w-6.5 flex-none place-items-center max-md:w-[calc(--spacing(4)+1rem)]",
        className
      )}
      {...props}
    />
  )
}

/**
 * A row with buttons of its own at its end, beside it and not in it: the account's row with Help and
 * Settings. `--sidebar-row-actions` is the room they take, one button's by default. While the sidebar
 * folds the edge passes over both, and folded only the row's icon is left.
 */
function SidebarSplitRow({
  actions,
  className,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  /** The buttons. `children` is the row, a `SidebarMenuButton` with an `icon`. */
  actions: React.ReactNode
}) {
  return (
    <div
      data-slot="sidebar-split-row"
      className={cn("relative [--sidebar-row-end:var(--sidebar-row-actions,--spacing(8))]", className)}
      {...props}
    >
      <div className="w-[calc(100%-var(--sidebar-row-end))] in-data-[slot=sidebar-column]:w-[min(100%,var(--sidebar-row-width))] in-data-[slot=sidebar-column]:[--sidebar-row-width:calc(var(--sidebar-width)-(--spacing(4))-var(--sidebar-row-end))]">
        {children}
      </div>
      <SidebarOpenOnly className="absolute inset-y-0 end-0 flex items-center gap-1 opacity-100 in-data-[slot=sidebar-column]:start-[calc(var(--sidebar-width)-(--spacing(3))-var(--sidebar-row-end))] in-data-[slot=sidebar-column]:end-auto in-data-[slot=sidebar-column]:w-auto">
        {actions}
      </SidebarOpenOnly>
    </div>
  )
}

/**
 * A `SearchInput` as a row of the sidebar. Its magnifier stands in the rows' icon column and stays as
 * the sidebar folds; folded, a press on it opens the sidebar and puts the caret in the field.
 */
function SidebarSearch({
  className,
  icon = <SearchIcon aria-hidden />,
  ref,
  ...props
}: Omit<React.ComponentProps<typeof SearchInput>, "size">) {
  const t = useKitStrings()
  const { isMobile, state, setOpen } = useSidebar()
  const field = React.useRef<HTMLInputElement>(null)
  const setField = useComposedRefs(field, ref)
  const label = props["aria-label"] ?? t.search
  return (
    <div
      data-slot="sidebar-search"
      className={cn("relative h-6.5 in-data-folding:overflow-clip in-data-folding:rounded-md", className)}
    >
      <SidebarOpenOnly className="in-data-[slot=sidebar-column]:w-[max(100%,var(--sidebar-row-width))]">
        <SearchInput
          {...props}
          ref={setField}
          size="sm"
          icon={null}
          className="[--bar-field:--spacing(6.5)] [--search-input-start:calc(--spacing(7.5)-1px)] max-md:[--search-input-start:calc(--spacing(4)+1rem-1px)]"
        />
      </SidebarOpenOnly>
      {state === "collapsed" && !isMobile && (
        <SidebarMenuButton
          size="compact"
          className="absolute inset-0"
          aria-label={label}
          tooltip={label}
          onClick={() => {
            flushSync(() => setOpen(true))
            field.current?.focus()
          }}
        />
      )}
      <SidebarMenuIcon className="pointer-events-none absolute start-0 top-0 text-muted-foreground peer-hover/menu-button:text-inherit">
        {icon}
      </SidebarMenuIcon>
    </div>
  )
}

function SidebarMenuButton(
  allProps: useRender.ComponentProps<"button"> &
    React.ComponentProps<"button"> & {
      isActive?: boolean
      tooltip?: string | React.ComponentProps<typeof TooltipContent>
      /**
       * The row's icon, for a sidebar that keeps its layout while it folds (`layout="expanded"`):
       * it stands in a cell that is there in both states, and what the row holds beside it is laid
       * out once at the open width and cut at the row's end.
       */
      icon?: React.ReactNode
    } & VariantProps<typeof sidebarMenuButtonVariants>,
) {
  let { render, isActive, variant = "default", size = "default", tooltip, className, icon, ...props } = allProps
  if (icon !== undefined) {
    const label = props.children
    props.children = (
      <span
        data-slot="sidebar-menu-fill"
        className="flex h-full min-w-0 flex-[1_0_max(100%,var(--sidebar-row-width,0px))] items-center pe-2 group-data-[has-action]/menu-item:pe-7 group-data-[has-badge]/menu-item:pe-[max(--spacing(7),calc(var(--sidebar-menu-badge-width,0px)+--spacing(2)))]"
      >
        <SidebarMenuIcon className="me-1 max-md:me-0">{icon}</SidebarMenuIcon>
        {label}
      </span>
    )
  }
  // The label span truncates (shadcn's [&>span:last-child]:truncate); while cut, the button
  // carries the full label as a title. Collapsed to icons its tooltip carries the label, and a
  // native title would only show a second one: asked as the pointer arrives, so that collapsing
  // the sidebar renders no row.
  const collapsed = React.useContext(SidebarCollapsedRef)
  const titled = React.useCallback(() => !collapsed.current, [collapsed])
  const titleRef = useOverflowTitle<HTMLButtonElement>({
    deep: true,
    title: props.title,
    enabled: tooltip ? titled : true,
  })
  const comp = useRender({
    defaultTagName: "button",
    ref: titleRef,
    props: mergeProps<"button">(
      {
        className: cn(
          sidebarMenuButtonVariants({ variant, size }),
          // Cut, but for a mark that hangs over the icon's corner. A right-click on a Mac selects the
          // word under it.
          icon !== undefined &&
            "overflow-clip [overflow-clip-margin:--spacing(0.5)] p-0 select-none [[data-keep-rows]_&]:transition-[color,background-color] [[data-keep-rows]_&]:duration-(--duration-spring-effects-fast) [[data-keep-rows]_&]:ease-(--ease-spring-effects-fast) [[data-fold=folded]_[data-keep-rows]_&]:w-[calc(var(--sidebar-width-icon)-(--spacing(4)))]",
          className
        ),
      },
      props
    ),
    render: !tooltip ? render : <TooltipTrigger render={render} />,
    state: {
      slot: "sidebar-menu-button",
      sidebar: "menu-button",
      size,
      active: Boolean(isActive),
      destination: isActive !== undefined,
      "icon-cell": icon !== undefined,
    },
  })

  if (!tooltip) {
    return comp
  }

  if (typeof tooltip === "string") {
    tooltip = {
      children: tooltip,
    }
  }

  return (
    <Tooltip>
      {comp}
      <SidebarMenuTooltip {...tooltip} />
    </Tooltip>
  )
}

function SidebarMenuAction(
  allProps: useRender.ComponentProps<"button"> &
    React.ComponentProps<"button"> & {
      showOnHover?: boolean
    },
) {
  const { className, render, showOnHover = false, ref, ...props } = allProps
  const localRef = React.useRef<HTMLButtonElement>(null)
  const composedRef = useComposedRefs(localRef, ref)
  useAncestorFlag(localRef, '[data-slot="sidebar-menu-item"]', "data-has-action")
  return useRender({
    defaultTagName: "button",
    ref: composedRef,
    props: mergeProps<"button">(
      {
        className: cn(
          "pk-sidebar-menu-action flex items-center justify-center outline-hidden transition-transform sidebar-icon:hidden after:absolute after:inset-[calc(50%-var(--spacing-click)/2)] [&>svg]:shrink-0",
          showOnHover &&
            "group-hover/menu-item:opacity-100 peer-data-active/menu-button:text-sidebar-accent-foreground aria-expanded:opacity-100 pointer-coarse:opacity-100 md:opacity-[var(--menu-item-focused,0)]",
          className
        ),
      },
      props
    ),
    render,
    state: {
      slot: "sidebar-menu-action",
      sidebar: "menu-action",
    },
  })
}

/* A count is the badge's only fact, so it is never cut: the badge is as wide as its text. It
   writes its width to the menu item (--sidebar-menu-badge-width), and the menu button reserves
   that much end padding, so the title gives up the space and truncates first. */
const badgeWidthCallbacks = new Map<HTMLElement, (entry?: ResizeObserverEntry) => void>()
let sharedBadgeRO: ResizeObserver | null = null
let sharedBadgeROImpl: typeof ResizeObserver | null = null

function getSharedBadgeRO(): ResizeObserver | null {
  if (typeof ResizeObserver === "undefined") return null
  if (sharedBadgeROImpl !== ResizeObserver) {
    sharedBadgeRO?.disconnect()
    sharedBadgeROImpl = ResizeObserver
    sharedBadgeRO = new ResizeObserver((entries) => {
      if (!entries) {
        for (const fn of badgeWidthCallbacks.values()) fn()
        return
      }
      for (let i = 0; i < entries.length; i++) {
        const entry = entries[i]
        const el = entry?.target
        if (el instanceof HTMLElement) badgeWidthCallbacks.get(el)?.(entry)
      }
    })
  }
  return sharedBadgeRO
}

function SidebarMenuBadge(allProps: React.ComponentProps<"div">) {
  const { className, children, ref, ...props } = allProps
  const own = React.useRef<HTMLDivElement | null>(null)
  React.useLayoutEffect(() => {
    const badge = own.current
    const item = badge?.parentElement
    if (!badge || !item) return
    const releaseFlag = incrementFlag(
      item.closest<HTMLElement>('[data-slot="sidebar-menu-item"]'),
      "data-has-badge",
    )
    const write = (entry?: ResizeObserverEntry) => {
      const w = entry?.borderBoxSize?.[0]?.inlineSize ?? badge.getBoundingClientRect().width
      item.style.setProperty("--sidebar-menu-badge-width", `${w}px`)
    }
    const hasNativeRO =
      typeof ResizeObserver !== "undefined" && String(ResizeObserver).includes("[native code]")
    if (!hasNativeRO) {
      write()
      const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver((entries) => write(entries?.[0]))
      observer?.observe(badge)
      return () => {
        releaseFlag()
        observer?.disconnect()
        item.style.removeProperty("--sidebar-menu-badge-width")
      }
    }
    const ro = getSharedBadgeRO()
    if (!ro) return () => releaseFlag()
    badgeWidthCallbacks.set(badge, write)
    ro.observe(badge, { box: "border-box" })
    return () => {
      releaseFlag()
      ro.unobserve(badge)
      badgeWidthCallbacks.delete(badge)
      item.style.removeProperty("--sidebar-menu-badge-width")
    }
  }, [])
  const setRef = useComposedRefs(own, ref)
  return (
    <div
      ref={setRef}
      data-slot="sidebar-menu-badge"
      data-sidebar="menu-badge"
      className={cn(
        "pk-sidebar-menu-badge flex items-center justify-end select-none sidebar-icon:hidden",
        className
      )}
      {...props}
    >
      {children}
    </div>
  )
}

function SidebarMenuSkeleton({
  className,
  showIcon = false,
  ...props
}: React.ComponentProps<"div"> & {
  showIcon?: boolean
}) {
  // Random width between 50 to 90%.
  const [width] = React.useState(() => {
    return `${Math.floor(Math.random() * 40) + 50}%`
  })

  return (
    <div
      data-slot="sidebar-menu-skeleton"
      data-sidebar="menu-skeleton"
      className={cn("pk-sidebar-menu-skeleton flex items-center", className)}
      {...props}
    >
      {showIcon && (
        <Skeleton
          className="pk-sidebar-menu-skeleton-icon"
          data-sidebar="menu-skeleton-icon"
        />
      )}
      <Skeleton
        className="pk-sidebar-menu-skeleton-text max-w-(--skeleton-width) flex-1"
        data-sidebar="menu-skeleton-text"
        style={
          {
            "--skeleton-width": width,
          } as React.CSSProperties
        }
      />
    </div>
  )
}

function SidebarMenuSub({ className, ...props }: React.ComponentProps<"ul">) {
  return (
    <ul
      data-slot="sidebar-menu-sub"
      data-sidebar="menu-sub"
      className={cn("pk-sidebar-menu-sub min-w-0 flex-col", className)}
      {...props}
    />
  )
}

function SidebarMenuSubItem({
  className,
  ...props
}: React.ComponentProps<"li">) {
  return (
    <li
      data-slot="sidebar-menu-sub-item"
      data-sidebar="menu-sub-item"
      className={cn("group/menu-sub-item relative", className)}
      {...props}
    />
  )
}

function SidebarMenuSubButton({
  render,
  size = "md",
  isActive,
  className,
  ...props
}: useRender.ComponentProps<"a"> &
  React.ComponentProps<"a"> & {
    size?: "sm" | "md"
    isActive?: boolean
  }) {
  return useRender({
    defaultTagName: "a",
    props: mergeProps<"a">(
      {
        className: cn(
          "pk-sidebar-menu-sub-button flex min-w-0 -translate-x-px items-center overflow-hidden outline-hidden sidebar-icon:hidden disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 [&>span:last-child]:truncate [&>svg]:shrink-0",
          className
        ),
      },
      props
    ),
    render,
    state: {
      slot: "sidebar-menu-sub-button",
      sidebar: "menu-sub-button",
      size,
      active: Boolean(isActive),
      destination: isActive !== undefined,
    },
  })
}

// app shell build-out
// While it moves, `--sidebar-width` is on the sidebar and on what says `data-beside-sidebar`, so
// nothing renders; let go, it is on the provider.
/**
 * Lets the reader size the open sidebar by dragging its end edge (or with the arrow keys while it
 * has focus; Home and End go to the bounds, a double click back to the width it started with). Put
 * it inside `Sidebar`, in place of `SidebarRail`. `onValueChange` reports the width in px on every
 * move, `onValueCommitted` once per gesture: store it then, and hand it back in the provider's
 * `style={{ "--sidebar-width": "280px" }}`. It is hidden while the sidebar is collapsed and on
 * phones, where the sidebar is a sheet.
 */
function SidebarResizeHandle({
  className,
  min = 200,
  max = 480,
  step = 16,
  defaultWidth,
  onReset,
  onValueChange,
  onValueCommitted,
  onPointerDown,
  onKeyDown,
  onDoubleClick,
  ...props
}: Omit<React.ComponentProps<"div">, "children"> & {
  /** The narrowest the reader can make it, in px. */
  min?: number
  /** The widest, in px; never more than 60% of the window. */
  max?: number
  /** How far one arrow key moves it, in px. */
  step?: number
  /**
   * The width a double click returns to, in px, committed through `onValueCommitted`. Without it
   * (and without `onReset`) a double click returns to the width the sidebar started at.
   */
  defaultWidth?: number
  /**
   * Called on a double click instead of committing a width: the app drops the width it kept and
   * renders its default. With `defaultWidth` the sidebar also takes that width at once.
   */
  onReset?: () => void
  onValueChange?: (width: number) => void
  onValueCommitted?: (width: number) => void
}) {
  const t = useKitStrings()
  const { isMobile, state } = useSidebar()
  const ref = React.useRef<HTMLDivElement>(null)
  const initial = React.useRef<number | null>(null)
  const { size: width, apply, drag } = useResizeHandle({
    ref,
    shown: !isMobile && state === "expanded",
    root: '[data-slot="sidebar-wrapper"]',
    // And what an app stands beside the sidebar by the same property.
    moving: '[data-slot="sidebar"], [data-beside-sidebar]',
    property: "--sidebar-width",
    settled: '[data-slot="sidebar-resize-size"]',
    axis: "width",
    bound: (px) => Math.round(Math.min(Math.min(max, window.innerWidth * 0.6), Math.max(min, px))),
    change: (px, done) => (done ? onValueCommitted : onValueChange)?.(px),
  })
  const sidebar = () => ref.current?.closest<HTMLElement>('[data-slot="sidebar-container"]') ?? null

  if (isMobile) return null

  return (
    <div
      ref={ref}
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={t.resizeSidebar}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={width ?? undefined}
      data-slot="sidebar-resize-handle"
      data-sidebar="resize-handle"
      className={cn(
        "pk-sidebar-resize-handle absolute inset-y-0 z-20 w-2 min-w-0! touch-none group-data-[side=left]:-end-1 group-data-[side=right]:-start-1",
        state === "collapsed" && "hidden",
        className
      )}
      onPointerDown={(event) => {
        onPointerDown?.(event)
        const container = sidebar()
        if (event.defaultPrevented || event.button !== 0 || !container) return
        initial.current ??= width
        const edge = container.getBoundingClientRect()
        if (container.getAttribute("data-side") === "right")
          drag(event, edge.width, (pointer) => edge.right - pointer.clientX)
        else drag(event, edge.width, (pointer) => pointer.clientX - edge.left)
      }}
      onKeyDown={(event) => {
        onKeyDown?.(event)
        if (event.defaultPrevented) return
        initial.current ??= width
        const base = width ?? min
        const grow = sidebar()?.getAttribute("data-side") === "right" ? -1 : 1
        const next =
          event.key === "ArrowRight"
            ? base + step * grow
            : event.key === "ArrowLeft"
              ? base - step * grow
              : event.key === "Home"
                ? min
                : event.key === "End"
                  ? max
                  : null
        if (next === null) return
        event.preventDefault()
        const committed = apply(next)
        onValueCommitted?.(committed)
      }}
      onDoubleClick={(event) => {
        onDoubleClick?.(event)
        if (event.defaultPrevented) return
        const to = defaultWidth ?? (onReset ? null : initial.current)
        const reset = to === null ? null : apply(to)
        if (onReset) onReset()
        else if (reset !== null) onValueCommitted?.(reset)
      }}
      {...props}
    >
      {/* As wide as the sidebar is to be from the first frame, while the sidebar itself is still on
          its way there: the handle reads its value off it. */}
      <span
        aria-hidden
        data-slot="sidebar-resize-size"
        style={{ position: "absolute", insetInlineEnd: 0, width: "var(--sidebar-width)", visibility: "hidden" }}
      />
    </div>
  )
}

export {
  Sidebar,
  SidebarColumn,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInput,
  SidebarInset,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuIcon,
  SidebarMenuItem,
  SidebarMenuSkeleton,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarOpenOnly,
  SidebarProvider,
  SidebarRail,
  SidebarRailOnly,
  SidebarSearch,
  SidebarSeparator,
  SidebarSplitRow,
  SidebarTrigger,
  useSidebar,
  sidebarMenuButtonVariants,
  // app shell build-out
  SidebarResizeHandle,
}
