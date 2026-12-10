"use client"

import * as React from "react"
import {
  BotIcon,
  FolderIcon,
  MessageCircleIcon,
  ServerIcon,
  SettingsIcon,
} from "kubai-icons-react"
import {
  PlusIcon,
  SidebarIcon,
} from "kubai-icons-react/line"
import { NavIcon } from "../site/nav-icon"

import {
  AppShell,
  AppShellBody,
  AppShellHeader,
  Bubble,
  BubbleContent,
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
  Button,
  CodeBlock,
  CodeBlockContent,
  Confirmation,
  ConfirmationAction,
  ConfirmationActions,
  ConfirmationRequest,
  ConfirmationTitle,
  Message,
  MessageContent,
  PromptInput,
  PromptInputBody,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTextarea,
  Separator,
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarResizeHandle,
  SidebarTrigger,
  TitleBar,
  TitleBarControl,
  TitleBarControls,
  TitleBarTitle,
} from "@prismshadow/penguin-kit"

import { sessions as demo } from "../blocks/demo-data"

// The active sessions, newest first (now, 3m, 8m). The one waiting for an approval carries the badge.
const sessions = [
  { title: "Fix the flaky upload test", badge: 0 },
  { title: "Bump Vite and fix the build", badge: 0 },
  { title: "Fix flaky e2e in session list", badge: 1 },
]
const waitingFor = demo.fixFlaky.waitingFor!

export default function AppShellDemo() {
  const [maximized, setMaximized] = React.useState(false)
  return (
    <SidebarProvider>
      <AppShell>
        <TitleBar platform="windows">
          <SidebarTrigger className="max-md:hidden">
            <NavIcon icon={SidebarIcon} className="pk-rtl-flip" />
          </SidebarTrigger>
          <TitleBarTitle>PenguinHarness</TitleBarTitle>
          <TitleBarControls>
            <TitleBarControl action="minimize" />
            <TitleBarControl
              action={maximized ? "restore" : "maximize"}
              onClick={() => setMaximized((m) => !m)}
            />
            <TitleBarControl action="close" />
          </TitleBarControls>
        </TitleBar>
        <AppShellBody>
          <Sidebar collapsible="icon">
            <SidebarHeader>
              <Button className="justify-start group-data-[collapsible=icon]:size-8 group-data-[collapsible=icon]:p-0">
                <NavIcon icon={PlusIcon} />
                <span className="group-data-[collapsible=icon]:hidden">New session</span>
              </Button>
            </SidebarHeader>
            <SidebarContent>
              <SidebarGroup>
                <SidebarMenu>
                  <SidebarMenuItem>
                    <SidebarMenuButton tooltip="Sessions" isActive>
                      <NavIcon icon={MessageCircleIcon} />
                      <span>Sessions</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                  <SidebarMenuItem>
                    <SidebarMenuButton tooltip="Agents">
                      <NavIcon icon={BotIcon} />
                      <span>Agents</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                  <SidebarMenuItem>
                    <SidebarMenuButton tooltip="Machines">
                      <NavIcon icon={ServerIcon} />
                      <span>Machines</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                  <SidebarMenuItem>
                    <SidebarMenuButton tooltip="Settings">
                      <NavIcon icon={SettingsIcon} />
                      <span>Settings</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                </SidebarMenu>
              </SidebarGroup>
              <SidebarGroup>
                <SidebarGroupLabel>Recent</SidebarGroupLabel>
                <SidebarMenu>
                  {sessions.map((session) => (
                    <SidebarMenuItem key={session.title}>
                      <SidebarMenuButton tooltip={session.title}>
                        <NavIcon icon={FolderIcon} />
                        <span>{session.title}</span>
                      </SidebarMenuButton>
                      {session.badge > 0 && <SidebarMenuBadge>{session.badge}</SidebarMenuBadge>}
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroup>
            </SidebarContent>
            <SidebarResizeHandle />
          </Sidebar>
          <SidebarInset>
            <AppShellHeader>
              <SidebarTrigger className="md:hidden">
                <NavIcon icon={SidebarIcon} className="pk-rtl-flip" />
              </SidebarTrigger>
              <Separator orientation="vertical" className="data-[orientation=vertical]:h-4 md:hidden" />
              <Breadcrumb>
                <BreadcrumbList>
                  <BreadcrumbItem>
                    <BreadcrumbLink href="#">Sessions</BreadcrumbLink>
                  </BreadcrumbItem>
                  <BreadcrumbSeparator />
                  <BreadcrumbItem>
                    <BreadcrumbPage>Fix flaky e2e in session list</BreadcrumbPage>
                  </BreadcrumbItem>
                </BreadcrumbList>
              </Breadcrumb>
            </AppShellHeader>
            <div className="flex flex-1 flex-col">
              <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 p-4">
                <Message align="end">
                  <MessageContent>
                    <Bubble align="end" variant="muted">
                      <BubbleContent>
                        The session list e2e is flaky. Fix it.
                      </BubbleContent>
                    </Bubble>
                  </MessageContent>
                </Message>
                <Message>
                  <MessageContent className="gap-4 text-sm">
                    <p>
                      The test is fixed and passes. Next I want to push it to{" "}
                      <code className="font-mono">fix/session-list</code> on origin.
                      Nothing is merged.
                    </p>
                    <Confirmation state="approval-requested" approval={{}}>
                      <ConfirmationTitle>Run a shell command?</ConfirmationTitle>
                      <ConfirmationRequest>
                        <CodeBlock size="sm">
                          <CodeBlockContent wrap>
                            {waitingFor.command}
                          </CodeBlockContent>
                        </CodeBlock>
                      </ConfirmationRequest>
                      <ConfirmationActions>
                        <ConfirmationAction decision="deny">Deny</ConfirmationAction>
                        <ConfirmationAction decision="allow">Allow once</ConfirmationAction>
                      </ConfirmationActions>
                    </Confirmation>
                  </MessageContent>
                </Message>
              </div>
              <div className="bg-background sticky bottom-0 p-4 pt-0">
                <PromptInput className="mx-auto max-w-2xl" onSubmit={() => {}}>
                  <PromptInputBody>
                    <PromptInputTextarea placeholder="Reply to the agent…" />
                  </PromptInputBody>
                  <PromptInputFooter className="justify-end">
                    <PromptInputSubmit />
                  </PromptInputFooter>
                </PromptInput>
              </div>
            </div>
          </SidebarInset>
        </AppShellBody>
      </AppShell>
    </SidebarProvider>
  )
}
