"use client"

import { BotIcon, MessageCircleIcon, ServerIcon, SettingsIcon } from "kubai-icons-react"
import { PlusIcon, SidebarIcon } from "kubai-icons-react/line"
import { FolderIcon, MonitorIcon } from "lucide-react"
import { NavIcon } from "../site/nav-icon"

import {
  AppShell,
  AppShellBody,
  AppShellHeader,
  Button,
  PromptInput,
  PromptInputBody,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputDetails,
  PromptInputExpand,
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
} from "@prismshadow/penguin-kit"

const recent = ["Fix the flaky upload test", "Bump Vite and fix the build", "Write the 0.3 release notes"]

export default function AppShellSheet() {
  return (
    <SidebarProvider>
      <AppShell variant="sheet">
        <AppShellBody>
          <Sidebar>
            <SidebarHeader>
              <Button variant="outline" className="justify-start">
                <NavIcon icon={PlusIcon} />
                New chat
              </Button>
            </SidebarHeader>
            <SidebarContent>
              <SidebarGroup>
                <SidebarMenu>
                  <SidebarMenuItem>
                    <SidebarMenuButton isActive>
                      <NavIcon icon={MessageCircleIcon} />
                      <span>Chats</span>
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
                  <SidebarMenuItem>
                    <SidebarMenuButton>
                      <NavIcon icon={SettingsIcon} />
                      <span>Settings</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                </SidebarMenu>
              </SidebarGroup>
              <SidebarGroup>
                <SidebarGroupLabel>Recent</SidebarGroupLabel>
                <SidebarMenu>
                  {recent.map((title) => (
                    <SidebarMenuItem key={title}>
                      <SidebarMenuButton>
                        <span>{title}</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroup>
            </SidebarContent>
          </Sidebar>
          <SidebarInset>
            <AppShellHeader className="md:hidden">
              <SidebarTrigger>
                <NavIcon icon={SidebarIcon} className="pk-rtl-flip" />
              </SidebarTrigger>
            </AppShellHeader>
            <div className="flex flex-1 flex-col items-center justify-center gap-6 p-4">
              <h1 className="text-2xl font-medium tracking-tight">What’s next?</h1>
              <div className="w-full max-w-2xl">
                <PromptInput variant="raised" inline onSubmit={() => {}}>
                  <PromptInputBody>
                    <PromptInputTextarea hints={["Ask the agent to do something…", "Ask the agent…"]} className="ps-3" />
                  </PromptInputBody>
                  <PromptInputFooter className="justify-end">
                    <PromptInputSubmit />
                  </PromptInputFooter>
                  <PromptInputExpand />
                </PromptInput>
                <PromptInputDetails>
                  <Button variant="ghost">
                    <FolderIcon />
                    docs-site
                  </Button>
                  <Button variant="ghost">
                    <MonitorIcon />
                    build-server
                  </Button>
                </PromptInputDetails>
              </div>
            </div>
          </SidebarInset>
        </AppShellBody>
      </AppShell>
    </SidebarProvider>
  )
}
