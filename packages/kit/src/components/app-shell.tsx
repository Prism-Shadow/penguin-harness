"use client"

import * as React from "react"
import { cn } from "../lib/utils"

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
function AppShell({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="app-shell"
      className={cn("pk-app-shell relative flex h-svh w-full flex-col overflow-hidden", className)}
      {...props}
    />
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

export { AppShell, AppShellBody, AppShellHeader }
