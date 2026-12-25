"use client"

import * as React from "react"
import { hasChildElement } from "../lib/dom-flag"
import { useDrawnScrollbars } from "../lib/drawn-scrollbars"
import { SidebarContext } from "../lib/sidebar-context"
import { cn } from "../lib/utils"
import { useKitStrings } from "./kit-provider"

// Nothing here is fixed or transformed, so menus and dialogs opened from the columns are never
// trapped under a stacking context.
/**
 * The app window, inside a `SidebarProvider`: an optional `TitleBar` across the top, then
 * `AppShellBody` holding the columns, which are the Sidebar family's (`Sidebar`, `SidebarInset`),
 * plus an optional `Dock` on the end. The shell is exactly the viewport tall and never scrolls; the
 * inset (the main column) scrolls on its own. A `SidebarTrigger` on the title bar works.
 */
function AppShell({
  className,
  variant = "flat",
  children,
  ...props
}: React.ComponentProps<"div"> & {
  /**
   * `flat` (the default): the main column is ruled off from the sidebar and the title bar.
   * `sheet`: from `md` up the main column is a sheet laid on the one grey plane of title bar and
   * sidebar (DESIGN.md §Elevation). Below `md` it fills the screen.
   * `panes`: from `md` up the sidebar and the page are two surfaces side by side, the page's own bar
   * at the window's top. With the sidebar collapsed the whole window has the page's. Needs its two
   * `AppShellSurface`s.
   */
  variant?: "flat" | "sheet" | "panes"
}) {
  const drawnScrollbars = useDrawnScrollbars()
  const sidebar = React.useContext(SidebarContext)
  const hasDirectTitleBar = hasChildElement(
    children,
    (el) =>
      el.props["data-slot"] === "title-bar" ||
      (typeof el.type === "function" && el.type.name === "TitleBar"),
  )
  return (
    <div
      data-slot="app-shell"
      data-variant={variant}
      data-has-title-bar={hasDirectTitleBar ? "" : undefined}
      data-sidebar={variant === "panes" ? sidebar?.state : undefined}
      data-drawn-scrollbars={drawnScrollbars ? "" : undefined}
      className={cn("pk-app-shell relative flex h-svh w-full flex-col overflow-hidden", className)}
      {...props}
    >
      {children}
    </div>
  )
}

/** The row of columns under the title bar: `Sidebar`, `SidebarInset`, a `Dock`. */
function AppShellBody({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="app-shell-body"
      className={cn("pk-app-shell-body relative flex min-h-0 w-full flex-1", className)}
      {...props}
    />
  )
}

/**
 * What lies under the columns of a `variant="panes"` shell, for the eye alone. The first in
 * `AppShellBody` is the page's surface, whose edge goes over the sidebar's as that collapses. One
 * with `whole` after the `Sidebar` comes up over both, so the window ends as one surface.
 */
function AppShellSurface({ className, whole = false, ...props }: React.ComponentProps<"div"> & { whole?: boolean }) {
  return (
    <div
      aria-hidden
      data-slot="app-shell-surface"
      data-beside-sidebar={whole ? undefined : ""}
      className={cn(
        whole ? "pk-app-shell-whole inset-0" : "pk-app-shell-surface inset-y-0",
        "pointer-events-none absolute hidden md:block",
        className
      )}
      {...props}
    />
  )
}

/**
 * The bar at the top of the main column: a `SidebarTrigger`, a `Breadcrumb`, the page's tools. It
 * sticks while the column scrolls. With `className="md:hidden"` it is the phone's top bar, the way
 * to the sidebar (a sheet at that width) when the desktop has a title bar instead.
 */
function AppShellHeader({ className, ...props }: React.ComponentProps<"header">) {
  return (
    <header
      data-slot="app-shell-header"
      className={cn(
        "pk-app-shell-header sticky top-0 z-10 flex shrink-0 items-center",
        className
      )}
      {...props}
    />
  )
}

/**
 * The shell's first stop for the keyboard: a link that is hidden until it takes focus, then shows
 * at the top start corner over everything and moves focus past the sidebar to the main column.
 * `target` is the id of the main column's element, which takes `tabIndex={-1}` so it can hold
 * focus. Put it first inside `AppShell`.
 */
function AppShellSkipLink({
  className,
  target,
  children,
  onClick,
  ...props
}: Omit<React.ComponentProps<"a">, "href"> & {
  /** The id of the element focus moves to: the main column. */
  target: string
}) {
  const t = useKitStrings()
  return (
    <a
      data-slot="app-shell-skip-link"
      href={`#${target}`}
      className={cn("pk-app-shell-skip-link", className)}
      onClick={(event) => {
        onClick?.(event)
        if (event.defaultPrevented) return
        const main = document.getElementById(target)
        if (main === null) return
        // Focus, not the fragment: the address stays the app's, and a router that reads the hash
        // is not sent anywhere.
        event.preventDefault()
        main.focus()
      }}
      {...props}
    >
      {children ?? t.skipToContent}
    </a>
  )
}

export { AppShell, AppShellBody, AppShellHeader, AppShellSkipLink, AppShellSurface }
