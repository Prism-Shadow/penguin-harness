"use client"

import * as React from "react"
// PenguinHarness's own sidebar: Kubai line icons sized by NavIcon to match Lucide, toggle included.
import {
  BotIcon,
  FolderGitIcon,
  MessageCircleIcon,
  PlusIcon,
  ServerIcon,
  SettingsIcon,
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


const sessions = [
  { title: "Migrate settings forms to Field", badge: 0 },
  { title: "Fix the flaky upload test", badge: 1 },
  { title: "Draft release notes for 0.3", badge: 0 },
]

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
                        <NavIcon icon={FolderGitIcon} />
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
                    <BreadcrumbPage>Fix the flaky upload test</BreadcrumbPage>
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
                        The upload test fails about one run in five. Find out why.
                      </BubbleContent>
                    </Bubble>
                  </MessageContent>
                </Message>
                <Message>
                  <MessageContent className="gap-4 text-sm">
                    <p>
                      The test clicks Upload before the file input is attached. I
                      added a wait for the input. To be sure, I want to run the test
                      20 times.
                    </p>
                    <Confirmation state="approval-requested" approval={{}}>
                      <ConfirmationTitle>Run a shell command?</ConfirmationTitle>
                      <ConfirmationRequest>
                        <CodeBlock size="sm">
                          <CodeBlockContent wrap>
                            pnpm test e2e/upload.spec.ts --repeat-each 20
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
