"use client"

import * as React from "react"
import { BotIcon, MessageSquareIcon, ServerIcon } from "lucide-react"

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
                  <MessageSquareIcon />
                  <span>Sessions</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton>
                  <BotIcon />
                  <span>Agents</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton>
                  <ServerIcon />
                  <span>Machines</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroup>
        </SidebarContent>
        <SidebarResizeHandle min={200} max={420} onValueCommitted={setWidth} />
      </Sidebar>
      <SidebarInset>
        <header className="flex h-12 items-center gap-2 border-b px-3">
          <SidebarTrigger />
          <span className="text-muted-foreground text-sm">
            {width ? `Sidebar width: ${width}px` : "Drag the sidebar's edge"}
          </span>
        </header>
      </SidebarInset>
    </SidebarProvider>
  )
}
