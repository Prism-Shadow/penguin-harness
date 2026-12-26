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
