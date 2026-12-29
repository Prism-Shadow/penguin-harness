import * as React from "react"

export type SidebarContextProps = {
  state: "expanded" | "collapsed"
  open: boolean
  setOpen: (open: boolean) => void
  openMobile: boolean
  setOpenMobile: (open: boolean) => void
  isMobile: boolean
  toggleSidebar: () => void
}

// For the kit's own parts, null outside a provider. An app reads `useSidebar`.
export const SidebarContext = React.createContext<SidebarContextProps | null>(null)

/** Whether the sidebar is collapsed on screen, for what asks at an event: it stays the same object,
 * so reading it renders nothing as the sidebar collapses. */
export const SidebarCollapsedRef = React.createContext<React.RefObject<boolean>>({ current: false })

export function useSidebar() {
  const context = React.useContext(SidebarContext)
  if (!context) {
    throw new Error("useSidebar must be used within a SidebarProvider.")
  }

  return context
}
