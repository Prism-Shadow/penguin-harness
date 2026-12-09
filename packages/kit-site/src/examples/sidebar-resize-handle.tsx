"use client"

import * as React from "react"
// PenguinHarness's own sidebar: Kubai line icons at Lucide's size and stroke, toggle included.
import { BotIcon, MessageSquareIcon, ServerIcon, SidebarIcon } from "kubai-icons-react/line"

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

const kubai = { size: 16, strokeWidth: 1.75 } as const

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
                  <MessageSquareIcon {...kubai} />
                  <span>Sessions</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton>
                  <BotIcon {...kubai} />
                  <span>Agents</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton>
                  <ServerIcon {...kubai} />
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
          <SidebarTrigger>
            <SidebarIcon {...kubai} className="pk-rtl-flip" />
          </SidebarTrigger>
          <span className="text-muted-foreground text-sm">
            {width ? `Sidebar width: ${width}px` : "Drag the sidebar's edge"}
          </span>
        </header>
      </SidebarInset>
    </SidebarProvider>
  )
}
