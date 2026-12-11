"use client"

import * as React from "react"
// PenguinHarness's own sidebar: Kubai icons through NavIcon, destinations in colour and controls in line, toggle included.
import {
  BotIcon,
  MessageCircleIcon,
  ServerIcon,
} from "kubai-icons-react"
import {
  SidebarIcon,
} from "kubai-icons-react/line"
import { NavIcon } from "../site/nav-icon"

import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarResizeHandle,
  SidebarTrigger,
} from "@prismshadow/penguin-kit"


export default function SidebarResizeHandleDemo() {
  // Store the committed width (localStorage, a setting) and hand it back on the next visit.
  const [width, setWidth] = React.useState<number | null>(null)
  return (
    <SidebarProvider
      style={width ? ({ "--sidebar-width": `${width}px` } as React.CSSProperties) : undefined}
    >
      <Sidebar>
        <SidebarContent>
          <SidebarGroup>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton isActive>
                  <NavIcon icon={MessageCircleIcon} />
                  <span>Sessions</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton>
                  <NavIcon icon={BotIcon} />
                  <span>Agents</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton>
                  <NavIcon icon={ServerIcon} />
                  <span>Machines</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroup>
        </SidebarContent>
        <SidebarResizeHandle min={200} max={420} onValueCommitted={setWidth} onReset={() => setWidth(null)} />
      </Sidebar>
      <SidebarInset>
        <header className="flex h-12 items-center gap-2 border-b px-3">
          <SidebarTrigger>
            <NavIcon icon={SidebarIcon} className="pk-rtl-flip" />
          </SidebarTrigger>
          <span className="text-muted-foreground text-sm">
            {width ? `Sidebar width: ${width}px` : "Drag the sidebar’s edge"}
          </span>
        </header>
      </SidebarInset>
    </SidebarProvider>
  )
}
