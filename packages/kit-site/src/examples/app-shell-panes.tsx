"use client"

import { BotIcon, MessageCircleIcon, ServerIcon, SettingsIcon } from "kubai-icons-react"
import { SidebarIcon } from "kubai-icons-react/line"
import { NavIcon } from "../site/nav-icon"

import {
  AppShell,
  AppShellBody,
  AppShellHeader,
  AppShellSurface,
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
} from "@prismshadow/penguin-kit"

const places = [
  { name: "Chats", icon: MessageCircleIcon },
  { name: "Agents", icon: BotIcon },
  { name: "Machines", icon: ServerIcon },
  { name: "Settings", icon: SettingsIcon },
]

export default function AppShellPanes() {
  return (
    <SidebarProvider>
      <AppShell variant="panes" style={{ "--shell-row": "calc(var(--spacing) * 12)" } as React.CSSProperties}>
        <AppShellBody>
          <AppShellSurface />
          <Sidebar collapsible="icon">
            <SidebarContent>
              <SidebarGroup>
                <SidebarMenu>
                  {places.map(({ name, icon }, i) => (
                    <SidebarMenuItem key={name}>
                      <SidebarMenuButton isActive={i === 0} tooltip={name}>
                        <NavIcon icon={icon} />
                        <span>{name}</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroup>
            </SidebarContent>
          </Sidebar>
          <AppShellSurface whole />
          <SidebarInset>
            <AppShellHeader className="border-b-0 bg-transparent">
              <SidebarTrigger>
                <NavIcon icon={SidebarIcon} />
              </SidebarTrigger>
              <h1 className="text-sm font-medium">Chats</h1>
            </AppShellHeader>
            <p className="p-4 text-sm text-muted-foreground">Collapse the sidebar: the whole window becomes the page.</p>
          </SidebarInset>
        </AppShellBody>
      </AppShell>
    </SidebarProvider>
  )
}
