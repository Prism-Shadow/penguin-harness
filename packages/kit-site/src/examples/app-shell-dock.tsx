"use client"

import * as React from "react"
import { FileTextIcon, MessageSquareIcon, PanelRightIcon, TerminalIcon } from "lucide-react"

import {
  AppShell,
  AppShellBody,
  AppShellHeader,
  Dock,
  DockActions,
  DockClose,
  DockContent,
  DockHeader,
  DockResizeHandle,
  DockTab,
  DockTabList,
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  Toggle,
} from "@prismshadow/penguin-kit"

export default function AppShellDockDemo() {
  const [open, setOpen] = React.useState(true)
  return (
    <SidebarProvider>
      <AppShell>
        <AppShellBody>
          <Sidebar collapsible="icon">
            <SidebarContent>
              <SidebarGroup>
                <SidebarMenu>
                  <SidebarMenuItem>
                    <SidebarMenuButton tooltip="Sessions" isActive>
                      <MessageSquareIcon />
                      <span>Sessions</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                  <SidebarMenuItem>
                    <SidebarMenuButton tooltip="Files">
                      <FileTextIcon />
                      <span>Files</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                </SidebarMenu>
              </SidebarGroup>
            </SidebarContent>
          </Sidebar>
          <SidebarInset>
            <AppShellHeader>
              <SidebarTrigger />
              <span className="min-w-0 flex-1 truncate text-sm font-medium">
                Fix flaky e2e in session list
              </span>
              <Toggle size="sm" aria-label="Side panel" pressed={open} onPressedChange={setOpen}>
                <PanelRightIcon />
              </Toggle>
            </AppShellHeader>
            <div className="flex flex-col gap-3 p-4 text-sm">
              <p>The agent edited 4 files and is waiting for you to approve a shell command.</p>
              <div className="bg-muted/50 h-96 rounded-xl" />
            </div>
          </SidebarInset>
          <Dock side="right" open={open} onOpenChange={setOpen} defaultValue="terminal">
            <DockResizeHandle />
            <DockHeader>
              <DockTabList>
                <DockTab value="terminal">
                  <TerminalIcon />
                  Terminal
                </DockTab>
              </DockTabList>
              <DockActions>
                <DockClose />
              </DockActions>
            </DockHeader>
            <DockContent value="terminal" className="p-3 font-mono text-xs leading-relaxed">
              <pre>{"$ pnpm test\n✓ 128 passed\n✓ 3 skipped\nDone in 14.2s"}</pre>
            </DockContent>
          </Dock>
        </AppShellBody>
      </AppShell>
    </SidebarProvider>
  )
}
