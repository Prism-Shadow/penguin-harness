"use client"

import * as React from "react"
import { BellIcon, CpuIcon, InfoIcon, PaletteIcon, ServerIcon, SettingsIcon } from "lucide-react"

import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SettingsHero,
  SettingsHeroMedia,
  SettingsHeroTitle,
} from "@prismshadow/penguin-kit"

const sections = [
  { name: "General", icon: SettingsIcon },
  { name: "Appearance", icon: PaletteIcon },
  { name: "Notifications", icon: BellIcon },
  { name: "Machines", icon: ServerIcon },
  { name: "Models", icon: CpuIcon },
  { name: "About", icon: InfoIcon },
]

export function SidebarFilled() {
  const [current, setCurrent] = React.useState(sections[0])
  return (
    <SidebarProvider keyboardShortcut={false}>
      <Sidebar collapsible="none" className="h-svh border-e">
        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupLabel>Preferences</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu indicator>
                {sections.map((section) => (
                  <SidebarMenuItem key={section.name}>
                    <SidebarMenuButton
                      variant="filled"
                      isActive={section.name === current.name}
                      onClick={() => setCurrent(section)}
                    >
                      <section.icon />
                      <span>{section.name}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
      </Sidebar>
      <main className="min-w-0 flex-1 p-6">
        <SettingsHero>
          <SettingsHeroMedia>
            <current.icon className="size-10 text-muted-foreground" strokeWidth={1.5} />
          </SettingsHeroMedia>
          <SettingsHeroTitle>{current.name}</SettingsHeroTitle>
        </SettingsHero>
      </main>
    </SidebarProvider>
  )
}
