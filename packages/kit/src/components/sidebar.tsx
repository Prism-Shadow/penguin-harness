"use client"

import { PanelLeftIcon } from "lucide-react"
import * as React from "react"
import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { cva, type VariantProps } from "class-variance-authority"
import { hasChildElement, incrementFlag, useAncestorFlag } from "../lib/dom-flag"
import { useScrollFade } from "../lib/scroll"
import { truncateText, useComposedRefs, useOverflowTitle } from "../lib/text"
import { cn } from "../lib/utils"
import { useIndicator } from "../lib/indicator"
import { useKitStrings } from "./kit-provider"

import { useIsMobile } from "../hooks/use-mobile"
import { Button } from "./button"
import { Input } from "./input"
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

const SidebarContext = React.createContext<SidebarContextProps | null>(null)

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
     * `state` (the default): the sidebar takes its collapsed layout as it collapses. `expanded`: it
     * keeps the expanded one, marks included, and the app draws the collapsed sidebar over it from
     * `useSidebar`, so collapsing restyles nothing inside.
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
  const mobileWidth = React.useContext(SidebarMobileWidthContext)
  const sidebarRef = React.useRef<HTMLDivElement>(null)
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
        className={cn(
          "pk-sidebar-gap relative w-(--sidebar-width) bg-transparent",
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
        className={cn(
          "pk-sidebar-container fixed inset-y-0 z-10 hidden h-svh w-(--sidebar-width) data-[side=left]:left-0 data-[side=left]:group-data-[collapsible=offcanvas]:-translate-x-full data-[side=right]:right-0 data-[side=right]:group-data-[collapsible=offcanvas]:translate-x-full md:flex",
          // Adjust the padding for floating and inset variants.
          variant === "floating" || variant === "inset"
            ? "p-2 group-data-[collapsible=icon]:w-[calc(var(--sidebar-width-icon)+(--spacing(4))+2px)]"
            : "group-data-[collapsible=icon]:w-(--sidebar-width-icon) group-data-[side=left]:border-r group-data-[side=right]:border-l",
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

/** Toggles the sidebar. Its children replace the default panel icon, for an app whose sidebar draws
 * its icons from another set (DESIGN.md §Iconography: one component, one icon set). */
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
      {children ?? <PanelLeftIcon className="pk-rtl-flip" />}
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
        "pk-sidebar-rail absolute inset-y-0 z-20 hidden w-4 transition-[translate,background-color] group-data-[side=left]:-right-4 group-data-[side=right]:left-0 after:absolute after:inset-y-0 after:start-1/2 after:w-[2px] sm:flex ltr:-translate-x-1/2 rtl:-translate-x-1/2",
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
      className={cn("pk-sidebar-separator data-horizontal:w-auto", className)}
      {...props}
    />
  )
}

function SidebarContent({ className, ref, ...props }: React.ComponentProps<"div">) {
  const fadeRef = useScrollFade<HTMLDivElement>("y")
  return (
    <div
      ref={useComposedRefs(ref, fadeRef)}
      data-slot="sidebar-content"
      data-sidebar="content"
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
          "pk-sidebar-group-action flex aspect-square items-center justify-center outline-hidden transition-transform sidebar-icon:hidden after:absolute after:-inset-2 md:after:hidden [&>svg]:shrink-0",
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
 * does: `true` for a settings list's `variant="filled"` rows, `"soft"` for the default rows' soft
 * fill. It stands on a row's own button, never on a sub-item under it. `compact`: the rows of a
 * dense list (`SidebarMenuButton size="compact"`) stand half a unit apart.
 */
function SidebarMenu({
  indicator,
  compact,
  ...props
}: React.ComponentProps<"ul"> & { indicator?: boolean | "soft"; compact?: boolean }) {
  const list = { ...props, "data-compact": compact || undefined }
  return indicator ? <SidebarIndicatorMenu soft={indicator === "soft"} {...list} /> : <SidebarMenuList {...list} />
}

function SidebarIndicatorMenu({ className, ref, children, soft, ...props }: React.ComponentProps<"ul"> & { soft: boolean }) {
  const root = React.useRef<HTMLUListElement>(null)
  const fill = React.useRef<HTMLLIElement>(null)
  useIndicator(root, fill, ":scope>li>[data-active]", true)
  return (
    <SidebarMenuList ref={useComposedRefs(ref, root)} className={cn("relative isolate", className)} {...props}>
      <li ref={fill} role="none" aria-hidden data-soft={soft || undefined} className="pk-sidebar-menu-indicator" />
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
      className={cn("group/menu-item relative", className)}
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

function SidebarMenuButton(
  allProps: useRender.ComponentProps<"button"> &
    React.ComponentProps<"button"> & {
      isActive?: boolean
      tooltip?: string | React.ComponentProps<typeof TooltipContent>
    } & VariantProps<typeof sidebarMenuButtonVariants>,
) {
  let { render, isActive = false, variant = "default", size = "default", tooltip, className, ...props } = allProps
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
        className: cn(sidebarMenuButtonVariants({ variant, size }), className),
      },
      props
    ),
    render: !tooltip ? render : <TooltipTrigger render={render} />,
    state: {
      slot: "sidebar-menu-button",
      sidebar: "menu-button",
      size,
      active: isActive,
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
          "pk-sidebar-menu-action flex items-center justify-center outline-hidden transition-transform sidebar-icon:hidden after:absolute after:-inset-2 md:after:hidden [&>svg]:shrink-0",
          showOnHover &&
            "group-focus-within/menu-item:opacity-100 group-hover/menu-item:opacity-100 peer-data-active/menu-button:text-sidebar-accent-foreground aria-expanded:opacity-100 md:opacity-0",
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
        "pk-sidebar-menu-badge flex items-center justify-center select-none sidebar-icon:hidden",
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
  isActive = false,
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
      active: isActive,
    },
  })
}

// app shell build-out
/**
 * Lets the reader size the open sidebar by dragging its end edge (or with the arrow keys while it
 * has focus; Home and End go to the bounds, a double click back to the width it started with).
 * Put it inside `Sidebar`, in place of `SidebarRail`. It writes `--sidebar-width` on the provider
 * while it moves, so nothing re-renders per frame, and reports the width in px: `onValueChange`
 * on every move, `onValueCommitted` once per gesture, which is when to store it. Hand the stored
 * width back through the provider's `style={{ "--sidebar-width": "280px" }}`.
 * It is hidden while the sidebar is collapsed and on phones, where the sidebar is a sheet.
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
  const [width, setWidth] = React.useState<number | null>(null)

  const parts = () => {
    const handle = ref.current
    const wrapper = handle?.closest<HTMLElement>('[data-slot="sidebar-wrapper"]') ?? null
    const container = handle?.closest<HTMLElement>('[data-slot="sidebar-container"]') ?? null
    const side = container?.getAttribute("data-side") === "right" ? "right" : "left"
    return { wrapper, container, side }
  }
  const bound = (px: number) =>
    Math.round(Math.min(Math.min(max, window.innerWidth * 0.6), Math.max(min, px)))
  // Per move, on the DOM alone: the width, and the value the handle reports.
  const show = (px: number) => {
    const { wrapper } = parts()
    if (!wrapper) return px
    wrapper.style.setProperty("--sidebar-width", `${px}px`)
    ref.current?.setAttribute("aria-valuenow", String(px))
    onValueChange?.(px)
    return px
  }
  const apply = (px: number) => {
    show(px)
    setWidth(px)
    return px
  }
  const current = () => width ?? initial.current ?? min
  const ensureInitial = () => {
    if (initial.current !== null) return initial.current
    const measured = parts().container?.getBoundingClientRect().width
    if (measured) {
      const rounded = Math.round(measured)
      initial.current = rounded
      setWidth((prev) => prev ?? rounded)
      return rounded
    }
    return null
  }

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
      aria-valuenow={Math.round(current())}
      data-slot="sidebar-resize-handle"
      data-sidebar="resize-handle"
      className={cn(
        "pk-sidebar-resize-handle absolute inset-y-0 z-20 w-2 min-w-0! touch-none group-data-[side=left]:-end-1 group-data-[side=right]:-start-1 group-data-[state=collapsed]:hidden",
        className
      )}
      onFocus={(event) => {
        props.onFocus?.(event)
        if (state !== "collapsed") ensureInitial()
      }}
      onPointerDown={(event) => {
        onPointerDown?.(event)
        if (event.defaultPrevented || event.button !== 0) return
        const { wrapper, container, side } = parts()
        if (!wrapper || !container) return
        event.preventDefault()
        const handle = event.currentTarget
        handle.setPointerCapture(event.pointerId)
        wrapper.setAttribute("data-resizing", "")
        const edge = container.getBoundingClientRect()
        if (initial.current === null && edge.width) initial.current = Math.round(edge.width)
        let last = edge.width
        const move = (e: PointerEvent) => {
          const next = bound(side === "left" ? e.clientX - edge.left : edge.right - e.clientX)
          if (next !== last) last = show(next)
        }
        const up = () => {
          setWidth(Math.round(last))
          wrapper.removeAttribute("data-resizing")
          handle.removeEventListener("pointermove", move)
          handle.removeEventListener("pointerup", up)
          handle.removeEventListener("pointercancel", up)
          if (last !== edge.width) onValueCommitted?.(last)
        }
        handle.addEventListener("pointermove", move)
        handle.addEventListener("pointerup", up)
        handle.addEventListener("pointercancel", up)
      }}
      onKeyDown={(event) => {
        onKeyDown?.(event)
        if (event.defaultPrevented) return
        const base = width ?? ensureInitial() ?? min
        const grow = parts().side === "left" ? 1 : -1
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
        const committed = apply(bound(next))
        onValueCommitted?.(committed)
      }}
      onDoubleClick={(event) => {
        onDoubleClick?.(event)
        if (event.defaultPrevented) return
        if (defaultWidth !== undefined) {
          const reset = apply(bound(defaultWidth))
          if (onReset) onReset()
          else onValueCommitted?.(reset)
          return
        }
        if (onReset) {
          onReset()
          // The app renders its default width; read it back once it has.
          requestAnimationFrame(() => {
            const measured = parts().container?.getBoundingClientRect().width
            if (measured) setWidth(Math.round(measured))
          })
          return
        }
        if (initial.current === null) return
        const committed = apply(initial.current)
        onValueCommitted?.(committed)
      }}
      {...props}
    />
  )
}

export {
  Sidebar,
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
  SidebarMenuItem,
  SidebarMenuSkeleton,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarProvider,
  SidebarRail,
  SidebarSeparator,
  SidebarTrigger,
  useSidebar,
  sidebarMenuButtonVariants,
  // app shell build-out
  SidebarResizeHandle,
}
