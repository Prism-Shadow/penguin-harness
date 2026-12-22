"use client"

import * as React from "react"
import { hasChildElement } from "../lib/dom-flag"
import { useDrawnScrollbars } from "../lib/drawn-scrollbars"
import { cn } from "../lib/utils"
import { useKitStrings } from "./kit-provider"

/**
 * The app window, inside a `SidebarProvider`: an optional `TitleBar` across the top, then
 * `AppShellBody` holding the columns, which are the Sidebar family's (`Sidebar`, `SidebarInset`),
 * plus an optional `Dock` on the end. The shell is exactly the viewport tall and never
 * scrolls; the inset (the main column) scrolls on its own, so the title bar and the sidebar stay
 * put. Because the provider is outside, a `SidebarTrigger` on the title bar works.
 *
 * Inside the body the sidebar is laid out under the title bar rather than over the whole viewport,
 * and the main column is ruled off from the bar. Nothing here is fixed or transformed, so menus
 * and dialogs opened from the columns are never trapped under a stacking context.
 */
function AppShell({
  className,
  variant = "flat",
  children,
  ...props
}: React.ComponentProps<"div"> & {
  /**
   * `flat` (the default): the main column is ruled off from the sidebar and the title bar.
   * `sheet`: from `md` up the window is the chrome plane (title bar and sidebar on one grey, no
   * rule between them) and the main column a sheet laid on it, inset 8px, rounded, lifted by
   * shadow-sheet and a soft edge (DESIGN.md §Elevation). Below `md` the column fills the screen.
   */
  variant?: "flat" | "sheet"
}) {
  const drawnScrollbars = useDrawnScrollbars()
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

export { AppShell, AppShellBody, AppShellHeader, AppShellSkipLink }
